# One-command install of BattleCity (web + API + database schema) on a new hosting.
#
# Usage:
#   Copy deploy.env.example to deploy.env, fill in FTP / public URL / database values,
#   then run:
#     powershell -ExecutionPolicy Bypass -File scripts\install-hosting.ps1
#   Optional:
#     -ConfigFile <path>   use another env file
#     -DryRun              validate config and print the plan without touching the host
#     -SkipSmoke           skip the 36-check API smoke test
#     -UpdateApiBaseUrl    update the GitHub variable API_BASE_URL (needs GITHUB_TOKEN in env/file)
#     -ReleaseTag v0.7.0   create a git tag so CI publishes an APK pointing at the new API
#                          (implies -UpdateApiBaseUrl; needs GITHUB_TOKEN)
#
# The FTP account must be able to write to FTP_REMOTE_DIR (usually /public_html/battlecity).
# The MySQL database and user from the env file must already exist on the new host.
param(
  [string]$ConfigFile = (Join-Path (Split-Path -Parent $PSScriptRoot) 'deploy.env'),
  [switch]$DryRun,
  [switch]$SkipSmoke,
  [switch]$UpdateApiBaseUrl,
  [string]$ReleaseTag = ''
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$repoRoot = Split-Path -Parent $PSScriptRoot
$webDir = Join-Path $repoRoot 'web'
$apiDir = Join-Path $repoRoot 'api'
$schemaFile = Join-Path $repoRoot 'db\migrations\001_init.sql'

function Fail([string]$message) { throw $message }

function Read-EnvFile([string]$path) {
  if (-not (Test-Path $path)) { Fail "Config file not found: $path (copy deploy.env.example to deploy.env and fill it in)" }
  $values = @{}
  foreach ($line in Get-Content $path) {
    $trimmed = $line.Trim()
    if ($trimmed -eq '' -or $trimmed.StartsWith('#')) { continue }
    $i = $trimmed.IndexOf('=')
    if ($i -lt 1) { continue }
    $key = $trimmed.Substring(0, $i).Trim()
    $val = $trimmed.Substring($i + 1).Trim()
    if ($val.Length -ge 2 -and (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'")))) {
      $val = $val.Substring(1, $val.Length - 2)
    }
    $values[$key] = $val
  }
  return $values
}

function Require-Key($cfg, [string]$key) {
  if (-not $cfg.ContainsKey($key) -or [string]::IsNullOrWhiteSpace($cfg[$key])) { Fail "Missing required value in config: $key" }
  return [string]$cfg[$key]
}

function PhpString([string]$value) {
  return "'" + ($value -replace '\\', '\\' -replace "'", "\'") + "'"
}

function Build-ConfigPhp($cfg, [string]$publicUrl) {
  $origin = ([Uri]$publicUrl).GetLeftPart([UriPartial]::Authority)
  $origins = New-Object System.Collections.Generic.List[string]
  foreach ($o in @($origin, 'https://localhost', 'capacitor://localhost', 'http://localhost:8090')) {
    if ($o -and -not $origins.Contains($o)) { $origins.Add($o) }
  }
  if ($cfg.ContainsKey('CORS_ORIGINS')) {
    $extraOrigins = if ($cfg.ContainsKey('CORS_ORIGINS') -and $cfg['CORS_ORIGINS']) { $cfg['CORS_ORIGINS'] } else { '' }
    foreach ($o in ($extraOrigins -split ',')) {
      $t = $o.Trim()
      if ($t -and -not $origins.Contains($t)) { $origins.Add($t) }
    }
  }
  $db = $cfg['DB']
  $corsLines = ($origins | ForEach-Object { '        ' + (PhpString $_) + ',' }) -join "`n"
  $mcpToken = if ($cfg.ContainsKey('MCP_TOKEN')) { [string]$cfg['MCP_TOKEN'] } else { '' }
  $metricsToken = if ($cfg.ContainsKey('METRICS_TOKEN')) { [string]$cfg['METRICS_TOKEN'] } else { '' }
  $monitorToken = if ($cfg.ContainsKey('MONITOR_TOKEN')) { [string]$cfg['MONITOR_TOKEN'] } else { '' }
  $monitorEmail = if ($cfg.ContainsKey('MONITOR_EMAIL')) { [string]$cfg['MONITOR_EMAIL'] } else { '' }
  $monitorBudget = if ($cfg.ContainsKey('MONITOR_BUDGET_USD') -and $cfg['MONITOR_BUDGET_USD']) { [double]$cfg['MONITOR_BUDGET_USD'] } else { 60.0 }
  $monitorBudgetPhp = $monitorBudget.ToString([System.Globalization.CultureInfo]::InvariantCulture)
  $monitorResendKey = if ($cfg.ContainsKey('MONITOR_RESEND_KEY')) { [string]$cfg['MONITOR_RESEND_KEY'] } else { '' }
  $monitorEmailProvider = if ($monitorResendKey) { 'relay' } else { 'auto' }
  $get = { param($k, $d) if ($cfg.ContainsKey($k) -and $cfg[$k]) { [string]$cfg[$k] } else { $d } }
  $providerSpecs = @(
    @{ Name = 'gemini'; Url = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'; Key = (& $get 'GEMINI_API_KEY' ''); Model = (& $get 'GEMINI_MODEL' 'gemini-3.5-flash-lite'); Timeout = 40; MaxTokens = 1500; Headers = @{}; DisableThinking = $false },
    @{ Name = 'openrouter-glm'; Url = 'https://openrouter.ai/api/v1/chat/completions'; Key = (& $get 'OPENROUTER_API_KEY' ''); Model = (& $get 'OPENROUTER_MODEL' 'z-ai/glm-5.3:free'); Timeout = 60; MaxTokens = 2500; Headers = @{ 'X-Title' = 'BattleCity' }; DisableThinking = $false },
    @{ Name = 'groq'; Url = 'https://api.groq.com/openai/v1/chat/completions'; Key = (& $get 'GROQ_API_KEY' ''); Model = (& $get 'GROQ_MODEL' 'llama-3.3-70b-versatile'); Timeout = 30; MaxTokens = 1500; Headers = @{}; DisableThinking = $false },
    @{ Name = 'cerebras'; Url = 'https://api.cerebras.ai/v1/chat/completions'; Key = (& $get 'CEREBRAS_API_KEY' ''); Model = (& $get 'CEREBRAS_MODEL' 'gpt-oss-120b'); Timeout = 40; MaxTokens = 2500; Headers = @{}; DisableThinking = $false },
    @{ Name = 'mistral'; Url = 'https://api.mistral.ai/v1/chat/completions'; Key = (& $get 'MISTRAL_API_KEY' ''); Model = (& $get 'MISTRAL_MODEL' 'mistral-small-latest'); Timeout = 40; MaxTokens = 1500; Headers = @{}; DisableThinking = $false },
    @{ Name = 'sambanova'; Url = 'https://api.sambanova.ai/v1/chat/completions'; Key = (& $get 'SAMBANOVA_API_KEY' ''); Model = (& $get 'SAMBANOVA_MODEL' 'GLM-5.3'); Timeout = 50; MaxTokens = 1400; Headers = @{}; DisableThinking = $true }
  )
  $customKey = & $get 'MAP_AI_KEY' ''
  if ($customKey) {
    $customUrl = & $get 'MAP_AI_URL' 'https://opencode.ai/inference/go/openai/v1/chat/completions'
    $customModel = & $get 'MAP_AI_MODEL' 'glm-5.3-flash'
    $providerSpecs += @{ Name = 'custom'; Url = $customUrl; Key = $customKey; Model = $customModel; Timeout = 60; MaxTokens = 1400; Headers = @{}; DisableThinking = ($customModel -match 'glm') }
  }
  $providerBlocks = @()
  foreach ($p in $providerSpecs) {
    if (-not $p.Key) { continue }
    $lines = @(
      "                'name' => $(PhpString $p.Name),",
      "                'url' => $(PhpString $p.Url),",
      "                'key' => $(PhpString $p.Key),",
      "                'model' => $(PhpString $p.Model),",
      "                'timeout' => $($p.Timeout),",
      "                'attempts' => 2,",
      "                'max_tokens' => $($p.MaxTokens),",
      "                'temperature' => 0.9"
    )
    if ($p.DisableThinking) { $lines[-1] += ','; $lines += "                'disable_thinking' => true" }
    if ($p.Headers.Count -gt 0) {
      $lines[-1] += ','
      $headerItems = ($p.Headers.GetEnumerator() | ForEach-Object { "$(PhpString $_.Key) => $(PhpString $_.Value)" }) -join ', '
      $lines += "                'headers' => [$headerItems]"
    }
    $providerBlocks += "            [`n$($lines -join "`n")`n            ]"
  }
  if ($providerBlocks.Count -gt 0) {
    $providersPhp = "[`n" + ($providerBlocks -join ",`n") + "`n        ]"
  } else {
    $providersPhp = '[]'
  }
  return @"
<?php
// Generated by scripts/install-hosting.ps1 on $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss'). Do not commit.
return [
    'db' => [
        'host' => $(PhpString $db['host']),
        'port' => $([int]$db['port']),
        'name' => $(PhpString $db['name']),
        'user' => $(PhpString $db['user']),
        'pass' => $(PhpString $db['pass']),
    ],
    'token_days' => 30,
    'cors_origins' => [
$corsLines
    ],
    'map_ai' => [
        'providers' => $providersPhp,
    ],
    'mcp' => [
        'token' => $(PhpString $mcpToken),
    ],
    'metrics' => [
        'token' => $(PhpString $metricsToken),
    ],
    'monitoring' => [
        'token' => $(PhpString $monitorToken),
        'budget_usd' => $monitorBudgetPhp,
        'currency' => 'USD',
        'timezone' => 'UTC',
        'default_pricing' => ['prompt_per_million' => 0.0, 'completion_per_million' => 0.0],
        'pricing' => [
            'gemini-3.5-flash-lite' => ['prompt_per_million' => 0.10, 'completion_per_million' => 0.40],
        ],
        'email' => [
            'to' => $(PhpString $monitorEmail),
            'from' => 'BattleCity Monitor <noreply@co542363.tw1.ru>',
            'provider' => $(PhpString $monitorEmailProvider),
            'smtp' => ['host' => '', 'port' => 587, 'username' => '', 'password' => '', 'encryption' => 'tls', 'timeout' => 10],
            'relay' => ['type' => 'resend', 'url' => '', 'token' => $(PhpString $monitorResendKey)],
        ],
        'alerts' => [
            'enabled' => true,
            'error_window_minutes' => 60,
            'error_min_requests' => 2,
            'error_rate_threshold' => 0.5,
            'error_cooldown_minutes' => 60,
            'budget_cooldown_minutes' => 1440,
        ],
    ],
];
"@
}

function Build-InstallerPhp([string]$token) {
  $templatePath = Join-Path $PSScriptRoot 'hosting\install-schema.php'
  if (-not (Test-Path $templatePath)) { Fail "Installer template missing: $templatePath" }
  $bundle = [ordered]@{}
  foreach ($file in (Get-ChildItem (Join-Path $repoRoot 'db\migrations') -Filter *.sql | Sort-Object Name)) {
    $bundle[$file.Name] = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($file.FullName))
  }
  if ($bundle.Count -eq 0) { Fail 'No migrations found in db\migrations' }
  $bundleB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes(($bundle | ConvertTo-Json -Compress)))
  $template = [System.IO.File]::ReadAllText($templatePath)
  return $template.Replace('__TOKEN__', $token).Replace('__MIGRATIONS_B64__', $bundleB64)
}

function Invoke-WithRetry([scriptblock]$action, [string]$what, [int]$attempts = 5) {
  $lastError = $null
  for ($i = 1; $i -le $attempts; $i++) {
    try { return & $action }
    catch {
      $lastError = $_
      Start-Sleep -Milliseconds (400 * $i)
    }
  }
  Fail "$what failed after $attempts attempts: $($lastError.Exception.Message)"
}

$cfg = Read-EnvFile $ConfigFile

# --- configuration -----------------------------------------------------------
$ftpHost = Require-Key $cfg 'FTP_HOST'
$ftpUser = Require-Key $cfg 'FTP_USER'
$ftpPass = Require-Key $cfg 'FTP_PASSWORD'
$remoteDir = if ($cfg.ContainsKey('FTP_REMOTE_DIR') -and $cfg['FTP_REMOTE_DIR']) { $cfg['FTP_REMOTE_DIR'] } else { '/public_html/battlecity' }
if (-not $remoteDir.StartsWith('/')) { $remoteDir = '/' + $remoteDir }
$remoteDir = $remoteDir.TrimEnd('/')
$publicUrl = (Require-Key $cfg 'PUBLIC_URL').TrimEnd('/')
$apiBase = "$publicUrl/api/"
$origin = ([Uri]$publicUrl).GetLeftPart([UriPartial]::Authority)

$ftpPort = 21
if ($cfg.ContainsKey('FTP_PORT') -and $cfg['FTP_PORT']) { $ftpPort = [int]$cfg['FTP_PORT'] }
$ftpPassive = -not ($cfg.ContainsKey('FTP_PASSIVE') -and $cfg['FTP_PASSIVE'] -match '^(0|false|no)$')
$ftpTls = ($cfg.ContainsKey('FTP_TLS') -and $cfg['FTP_TLS'] -match '^(1|true|yes)$')
$githubToken = if ($cfg.ContainsKey('GITHUB_TOKEN')) { [string]$cfg['GITHUB_TOKEN'] } else { [string]$env:GITHUB_TOKEN }
if (-not $githubToken) { $githubToken = [string]$env:GITHUB_TOKEN }

# --- database config ---------------------------------------------------------
$port = 3306
if ($cfg.ContainsKey('DB_PORT') -and $cfg['DB_PORT']) { $port = [int]$cfg['DB_PORT'] }
foreach ($k in 'DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASS') { Require-Key $cfg $k | Out-Null }
$dbSettings = @{
  host = [string]$cfg['DB_HOST']
  port = $port
  name = [string]$cfg['DB_NAME']
  user = [string]$cfg['DB_USER']
  pass = [string]$cfg['DB_PASS']
}
$builderCfg = @{
  DB = $dbSettings
  CORS_ORIGINS = $cfg['CORS_ORIGINS']
  GEMINI_API_KEY = $cfg['GEMINI_API_KEY']
  GEMINI_MODEL = $cfg['GEMINI_MODEL']
  OPENROUTER_API_KEY = $cfg['OPENROUTER_API_KEY']
  OPENROUTER_MODEL = $cfg['OPENROUTER_MODEL']
  GROQ_API_KEY = $cfg['GROQ_API_KEY']
  GROQ_MODEL = $cfg['GROQ_MODEL']
  CEREBRAS_API_KEY = $cfg['CEREBRAS_API_KEY']
  CEREBRAS_MODEL = $cfg['CEREBRAS_MODEL']
  MISTRAL_API_KEY = $cfg['MISTRAL_API_KEY']
  MISTRAL_MODEL = $cfg['MISTRAL_MODEL']
  SAMBANOVA_API_KEY = $cfg['SAMBANOVA_API_KEY']
  SAMBANOVA_MODEL = $cfg['SAMBANOVA_MODEL']
  MAP_AI_URL = $cfg['MAP_AI_URL']
  MAP_AI_KEY = $cfg['MAP_AI_KEY']
  MAP_AI_MODEL = $cfg['MAP_AI_MODEL']
  MCP_TOKEN = $cfg['MCP_TOKEN']
  METRICS_TOKEN = $cfg['METRICS_TOKEN']
  MONITOR_TOKEN = $cfg['MONITOR_TOKEN']
  MONITOR_EMAIL = $cfg['MONITOR_EMAIL']
  MONITOR_BUDGET_USD = $cfg['MONITOR_BUDGET_USD']
  MONITOR_RESEND_KEY = $cfg['MONITOR_RESEND_KEY']
}

# --- payload -----------------------------------------------------------------
$webFiles = Get-ChildItem $webDir -Recurse -File -Force | Where-Object { $_.Name -notmatch '^\.DS_Store$' } | ForEach-Object {
  $_.FullName.Substring($webDir.Length + 1).Replace('\', '/')
}
$apiFiles = Get-ChildItem $apiDir -Recurse -File -Force | Where-Object { $_.Name -notin @('config.php', 'config.example.php', 'migrate.php') } | ForEach-Object {
  'api/' + $_.FullName.Substring($apiDir.Length + 1).Replace('\', '/')
}
$allUploads = @()
foreach ($rel in $webFiles) { $allUploads += @{ Rel = $rel; Source = (Join-Path $webDir ($rel -replace '/', '\')); Public = ($rel -notmatch '(^|/)\.') } }
foreach ($rel in $apiFiles) {
  $sub = $rel.Substring(4) # strip "api/"
  $allUploads += @{ Rel = $rel; Source = (Join-Path $apiDir ($sub -replace '/', '\')); Public = $false }
}

$apiBaseUrl = "ftp://${ftpHost}:${ftpPort}"
$token = [guid]::NewGuid().ToString('N')
$installerName = "_install_$($token.Substring(0, 10)).php"
$installerRel = "api/$installerName"

Write-Output "BattleCity hosting installer"
Write-Output "  site:      $publicUrl"
Write-Output "  api:       $apiBase"
Write-Output "  ftp:       ${ftpHost}:${ftpPort}$remoteDir (passive=$ftpPassive tls=$ftpTls)"
Write-Output "  database:  $($dbSettings['user'])@$($dbSettings['host']):$port/$($dbSettings['name'])"
Write-Output "  files:     $($allUploads.Count) + api/config.php + one-shot installer"

if ($DryRun) {
  $tempCfg = Join-Path ([System.IO.Path]::GetTempPath()) 'battlecity-dryrun-config.php'
  $tempInst = Join-Path ([System.IO.Path]::GetTempPath()) 'battlecity-dryrun-install.php'
  [System.IO.File]::WriteAllText($tempCfg, (Build-ConfigPhp $builderCfg $publicUrl), (New-Object System.Text.UTF8Encoding($false)))
  [System.IO.File]::WriteAllText($tempInst, (Build-InstallerPhp $token), (New-Object System.Text.UTF8Encoding($false)))
  Write-Output "Dry run: generated config $(Split-Path -Leaf $tempCfg) ($((Get-Item $tempCfg).Length) bytes) and installer $((Get-Item $tempInst).Length) bytes; nothing was sent to the host."
  foreach ($u in $allUploads) { Write-Output "  would upload $($u.Rel)" }
  Write-Output "  would upload api/config.php"
  Write-Output "  would upload $installerRel and call action=install"
  if (-not $SkipSmoke) { Write-Output "  would run scripts/api-smoke.ps1 -Base $apiBase and clean up smoke users" }
  if ($UpdateApiBaseUrl -or $ReleaseTag) { Write-Output "  would update GitHub variable API_BASE_URL=$apiBase" + $(if ($ReleaseTag) { " and create tag $ReleaseTag" } else { '' }) }
  exit 0
}

# --- FTP helpers -------------------------------------------------------------
function New-FtpRequest([string]$url, [string]$method) {
  $r = [System.Net.FtpWebRequest]::Create($url)
  $r.Method = $method
  $r.Credentials = New-Object System.Net.NetworkCredential($ftpUser, $ftpPass)
  $r.UseBinary = $true
  $r.UsePassive = $ftpPassive
  $r.EnableSsl = $ftpTls
  $r.KeepAlive = $false
  $r.Timeout = 30000
  return $r
}

function Ensure-FtpDirectory([string]$relDir) {
  $parts = $relDir.Trim('/') -split '/'
  $path = $remoteDir
  foreach ($part in $parts) {
    $path = "$path/$part"
    try {
      $req = New-FtpRequest ($apiBaseUrl + $path) ([System.Net.WebRequestMethods+Ftp]::MakeDirectory)
      $req.GetResponse().Close()
    } catch {
      # already exists is fine; uploads will fail clearly if it does not
    }
  }
}

function Upload-FtpFile([string]$localPath, [string]$relPath) {
  $remote = "$apiBaseUrl$remoteDir/$relPath"
  $temp = "$remote.new"
  $bytes = [System.IO.File]::ReadAllBytes($localPath)
  $up = New-FtpRequest $temp ([System.Net.WebRequestMethods+Ftp]::UploadFile)
  $up.ContentLength = $bytes.Length
  $stream = $up.GetRequestStream()
  $stream.Write($bytes, 0, $bytes.Length)
  $stream.Close()
  $up.GetResponse().Close()
  try {
    $del = New-FtpRequest $remote ([System.Net.WebRequestMethods+Ftp]::DeleteFile)
    $del.GetResponse().Close()
  } catch { }
  $rename = New-FtpRequest $temp ([System.Net.WebRequestMethods+Ftp]::Rename)
  $rename.RenameTo = "$remoteDir/$relPath"
  $rename.GetResponse().Close()
}

function Remove-FtpFile([string]$relPath) {
  try {
    $req = New-FtpRequest "$apiBaseUrl$remoteDir/$relPath" ([System.Net.WebRequestMethods+Ftp]::DeleteFile)
    $req.GetResponse().Close()
    return $true
  } catch { return $false }
}

function Invoke-Http([scriptblock]$action, [string]$what) {
  return Invoke-WithRetry $action $what 5
}

function Get-InstallerResult([string]$actionName) {
  return Invoke-Http {
    $u = "$apiBase${installerName}?t=$token&action=$actionName"
    $resp = Invoke-WebRequest -UseBasicParsing -Uri $u -TimeoutSec 40
    return ($resp.Content | ConvertFrom-Json)
  } "installer action $actionName"
}

# --- install -----------------------------------------------------------------
$tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("bc-install-" + $token.Substring(0, 8))
New-Item -ItemType Directory -Force -Path $tempDir | Out-Null
$installerUploaded = $false
try {
  Write-Output "[1/5] Uploading files over FTP..."
  foreach ($dir in 'api', 'api/src', 'css', 'js', 'audio') { Ensure-FtpDirectory $dir }

  $configPath = Join-Path $tempDir 'config.php'
  [System.IO.File]::WriteAllText($configPath, (Build-ConfigPhp $builderCfg $publicUrl), (New-Object System.Text.UTF8Encoding($false)))
  $installerPath = Join-Path $tempDir $installerName
  [System.IO.File]::WriteAllText($installerPath, (Build-InstallerPhp $token), (New-Object System.Text.UTF8Encoding($false)))

  foreach ($u in $allUploads) {
    Invoke-WithRetry { Upload-FtpFile $u.Source $u.Rel } "upload $($u.Rel)" 3 | Out-Null
  }
  Invoke-WithRetry { Upload-FtpFile $configPath 'api/config.php' } 'upload api/config.php' 3 | Out-Null
  Invoke-WithRetry { Upload-FtpFile $installerPath $installerRel } "upload $installerRel" 3 | Out-Null
  $installerUploaded = $true
  Write-Output "      uploaded $($allUploads.Count + 2) files"

  Write-Output "[2/5] Applying database schema..."
  $install = Get-InstallerResult 'install'
  if (-not $install.ok) { Fail "installer failed: $($install.error)" }
  Write-Output "      tables: $($install.tables -join ', ')"

  Write-Output "[3/5] Verifying deployed files..."
  Invoke-Http {
    $h = Invoke-WebRequest -UseBasicParsing -Uri "${apiBase}health" -TimeoutSec 30
    $j = $h.Content | ConvertFrom-Json
    if (-not $j.ok -or -not $j.db) { throw "health returned $($h.Content)" }
  } 'API health check' | Out-Null
  $hashOk = 0
  foreach ($u in $allUploads) {
    if (-not $u.Public) { continue }
    $localHash = (Get-FileHash $u.Source -Algorithm SHA256).Hash
    $tmp = Join-Path $tempDir ([IO.Path]::GetFileName($u.Rel))
    Invoke-Http {
      Invoke-WebRequest -UseBasicParsing -Uri "$publicUrl/$($u.Rel)" -OutFile $tmp -TimeoutSec 30
    } "download $($u.Rel)" | Out-Null
    if ((Get-FileHash $tmp -Algorithm SHA256).Hash -eq $localHash) { $hashOk++ }
    else { Fail "hash mismatch for $($u.Rel)" }
  }
  Write-Output "      $hashOk public files match local SHA-256; API health ok"

  if (-not $SkipSmoke) {
    Write-Output "[4/5] Running API smoke test (36 checks)..."
    $smoke = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'api-smoke.ps1') -Base $apiBase 2>&1 | Out-String
    $failed = ($LASTEXITCODE -ne 0) -or ($smoke -match 'FAIL|failed')
    $cleanup = Get-InstallerResult 'cleanup'
    if (-not $cleanup.ok) { Write-Warning "smoke test user cleanup failed: $($cleanup.error)" }
    if ($failed) { Fail "API smoke test failed:`n$smoke" }
    Write-Output "      $(($smoke -split "`r?`n" | Where-Object { $_ -match 'passed' } | Select-Object -Last 1).Trim())"
  } else {
    Write-Output "[4/5] Skipping API smoke test"
  }

  # The installer is no longer needed once schema, verification and smoke are done.
  if ($installerUploaded) {
    if (Remove-FtpFile $installerRel) { $installerUploaded = $false } else { Write-Warning "could not delete $installerRel over FTP; delete it manually" }
  }

  Write-Output "[5/5] Post-install hooks..."
  if ($UpdateApiBaseUrl -or $ReleaseTag) {
    if (-not $githubToken) { Fail "GITHUB_TOKEN is required for -UpdateApiBaseUrl / -ReleaseTag" }
    $remote = (& git -C $repoRoot remote get-url origin) -replace '\.git$', ''
    if ($remote -notmatch 'github\.com[:/]([^/]+)/([^/]+)$') { Fail "cannot parse GitHub repo from origin: $remote" }
    $ghRepo = "$($Matches[1])/$($Matches[2])"
    $headers = @{ Authorization = "Bearer $githubToken"; Accept = 'application/vnd.github+json'; 'User-Agent' = 'battlecity-installer' }
    try {
      $r = Invoke-WebRequest -UseBasicParsing -Method Put -Uri "https://api.github.com/repos/$ghRepo/actions/variables/API_BASE_URL" -Headers $headers -Body (@{ name = 'API_BASE_URL'; value = $apiBase } | ConvertTo-Json) -ContentType 'application/json' -TimeoutSec 30
      Write-Output "      GitHub variable API_BASE_URL set to $apiBase (HTTP $($r.StatusCode))"
    } catch {
      Fail "could not update GitHub variable API_BASE_URL: $($_.Exception.Message)"
    }
    if ($ReleaseTag) {
      $sha = (& git -C $repoRoot rev-parse HEAD).Trim()
      try {
        $r = Invoke-WebRequest -UseBasicParsing -Method Post -Uri "https://api.github.com/repos/$ghRepo/git/refs" -Headers $headers -Body (@{ ref = "refs/tags/$ReleaseTag"; sha = $sha } | ConvertTo-Json) -ContentType 'application/json' -TimeoutSec 30
        Write-Output "      tag $ReleaseTag created on $sha; GitHub Actions will publish the APK with API $apiBase"
      } catch {
        Fail "could not create tag $ReleaseTag`: $($_.Exception.Message)"
      }
    }
  } else {
    Write-Output "      skipped GitHub API_BASE_URL update (pass -UpdateApiBaseUrl / -ReleaseTag to enable)"
  }

  Write-Output ""
  Write-Output "BattleCity installed successfully:"
  Write-Output "  game: $publicUrl/"
  Write-Output "  api:  ${apiBase}health"
} finally {
  if ($installerUploaded) {
    if (Remove-FtpFile $installerRel) { Write-Output "Removed temporary installer $installerRel" }
    else { Write-Warning "Temporary installer $installerRel is still on the server; delete it now!" }
  }
  Remove-Item -Recurse -Force $tempDir -ErrorAction SilentlyContinue
}
