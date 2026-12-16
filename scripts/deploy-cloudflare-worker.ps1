# Deploys the BattleCity Gemini proxy Worker to Cloudflare and optionally wires it into the
# BattleCity API configs so the game host (whose region Gemini rejects) can still use Gemini.
#
# Files you provide (all under .local/, git-ignored):
#   .local\gemini.key           Gemini API key (already present)
#   .local\cloudflare.token     Cloudflare API token with "Edit Cloudflare Workers" permission
#   .local\cloudflare.account   Cloudflare Account ID (optional; auto-discovered if the token allows)
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts\deploy-cloudflare-worker.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\deploy-cloudflare-worker.ps1 -DryRun
#   powershell -ExecutionPolicy Bypass -File scripts\deploy-cloudflare-worker.ps1 -UpdateHostConfig -RemoveGoProvider
param(
  [string]$WorkerName = 'battlecity-gemini-proxy',
  [string]$WorkerDir = (Join-Path (Split-Path -Parent $PSScriptRoot) 'cloudflare-worker'),
  [switch]$DryRun,
  [switch]$UpdateHostConfig,
  [switch]$RemoveGoProvider
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$repoRoot = Split-Path -Parent $PSScriptRoot
$localDir = Join-Path $repoRoot '.local'
$geminiKeyFile = Join-Path $localDir 'gemini.key'
$cfTokenFile = Join-Path $localDir 'cloudflare.token'
$cfAccountFile = Join-Path $localDir 'cloudflare.account'
$workerTokenFile = Join-Path $localDir 'worker-token.txt'
$workerUrlFile = Join-Path $localDir 'worker-url.txt'
$ftpEnvFile = 'D:\work\AILearning\TestProject\ftp.env'

function Fail([string]$message) { throw $message }
function PhpEscape([string]$value) { return $value.Replace('\', '\\').Replace("'", "\'") }
function Read-Text([string]$path) { if (Test-Path $path) { return (Get-Content $path -Raw).Trim() } return '' }
function Invoke-Native([string]$exe, [string[]]$arguments) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $out = & $exe @arguments 2>&1 | Out-String
    $code = $LASTEXITCODE
  } finally { $ErrorActionPreference = $prev }
  return @{ Code = $code; Output = $out }
}

$geminiKey = Read-Text $geminiKeyFile
$cfToken = if ($env:CLOUDFLARE_API_TOKEN) { $env:CLOUDFLARE_API_TOKEN.Trim() } else { Read-Text $cfTokenFile }
$accountId = if ($env:CLOUDFLARE_ACCOUNT_ID) { $env:CLOUDFLARE_ACCOUNT_ID.Trim() } else { Read-Text $cfAccountFile }
$workerToken = Read-Text $workerTokenFile
if (-not $workerToken) {
  $workerToken = -join ((1..48) | ForEach-Object { '0123456789abcdef'[(Get-Random -Maximum 16)] })
}

if (-not $geminiKey) { Fail "Missing Gemini key: $geminiKeyFile" }
if (-not $cfToken -and -not $DryRun) { Fail "Missing Cloudflare API token: save it to $cfTokenFile (Workers Scripts:Edit permission) or set CLOUDFLARE_API_TOKEN" }
if (-not (Test-Path $WorkerDir)) { Fail "Worker directory missing: $WorkerDir" }

Write-Output "BattleCity Cloudflare Worker deploy"
Write-Output "  worker:   $WorkerName ($WorkerDir)"
Write-Output "  gemini:   key present ($($geminiKey.Length) chars)"
Write-Output "  account:  $(if ($accountId) { $accountId } else { 'not set (will auto-discover)' })"
Write-Output "  token:    $(if ($cfToken) { 'present' } else { 'missing' })"

if ($DryRun) {
  Write-Output "Dry run: worker source/config present; nothing was deployed."
  Write-Output "  would upload cloudflare-worker/src/index.js + wrangler.toml with wrangler"
  Write-Output "  would set Worker secrets GEMINI_API_KEY and PROXY_TOKEN (48 hex chars)"
  Write-Output "  would verify GET /health, unauthorized POST = 401, and one real Gemini chat request"
  if ($UpdateHostConfig) { Write-Output "  would add provider gemini-proxy to local config.php and to the host config.php over FTP" }
  if ($RemoveGoProvider) { Write-Output "  would remove opencode-go from the provider list" }
  exit 0
}

function Invoke-CfApi([string]$method, [string]$path, $body = $null) {
  $headers = @{ Authorization = "Bearer $cfToken"; Accept = 'application/json' }
  $reqArgs = @{ Method = $method; Uri = "https://api.cloudflare.com/client/v4$path"; Headers = $headers; TimeoutSec = 30; UseBasicParsing = $true }
  if ($null -ne $body) {
    $reqArgs.ContentType = 'application/json'
    $reqArgs.Body = ($body | ConvertTo-Json -Depth 6 -Compress)
  }
  $resp = Invoke-WebRequest @reqArgs
  $json = $resp.Content | ConvertFrom-Json
  if (-not $json.success) { Fail "Cloudflare API $path failed: $($json.errors | ConvertTo-Json -Compress)" }
  return $json.result
}

if (-not $accountId) {
  try {
    $accounts = Invoke-CfApi 'GET' '/accounts'
    $accountId = [string]($accounts | Select-Object -First 1).id
  } catch {
    Fail "Could not discover Cloudflare Account ID ($($_.Exception.Message)). Copy it from the Cloudflare dashboard (Workers & Pages) into $cfAccountFile and retry."
  }
}
if (-not $accountId) { Fail "Cloudflare Account ID is empty" }
Set-Content -Path $cfAccountFile -Value $accountId -NoNewline -Encoding ASCII
Set-Content -Path $workerTokenFile -Value $workerToken -NoNewline -Encoding ASCII

# --- locate npx / wrangler ---------------------------------------------------
$localWrangler = Join-Path $repoRoot 'node_modules\.bin\wrangler.cmd'
if (Test-Path $localWrangler) {
  $wranglerExe = $localWrangler
  $wranglerPrefix = @()
} else {
  $npx = Get-Command npx.cmd -ErrorAction SilentlyContinue
  if (-not $npx) { $npx = Get-Command npx -ErrorAction SilentlyContinue }
  if (-not $npx) {
    $candidate = 'C:\Program Files\nodejs\npx.cmd'
    if (Test-Path $candidate) { $npxPath = $candidate } else { Fail 'npx not found; install Node.js 20+' }
  } else { $npxPath = $npx.Source }
  $wranglerExe = $npxPath
  $wranglerPrefix = @('--yes', 'wrangler@4')
}
$nodeDir = 'C:\Program Files\nodejs'
if (-not (Get-Command node.exe -ErrorAction SilentlyContinue) -and (Test-Path (Join-Path $nodeDir 'node.exe'))) {
  $env:Path = "$nodeDir;$env:Path"
}
$oldEnv = @{
  token = $env:CLOUDFLARE_API_TOKEN
  account = $env:CLOUDFLARE_ACCOUNT_ID
  metrics = $env:WRANGLER_SEND_METRICS
  ci = $env:CI
}
$env:CLOUDFLARE_API_TOKEN = $cfToken
$env:CLOUDFLARE_ACCOUNT_ID = $accountId
$env:WRANGLER_SEND_METRICS = 'false'
$env:CI = 'true'
$secretsFile = Join-Path $WorkerDir '.secrets.tmp.json'

try {
  Write-Output "[1/4] Deploying Worker with wrangler..."
  Push-Location $WorkerDir
  try {
    $res = Invoke-Native $wranglerExe ($wranglerPrefix + @('deploy'))
    $deployOut = $res.Output
    if ($res.Code -ne 0) { Fail "wrangler deploy failed (exit $($res.Code)): $deployOut" }
  } finally { Pop-Location }
  $workerUrl = ''
  if ($deployOut -match 'https://[A-Za-z0-9.-]+\.workers\.dev') { $workerUrl = $Matches[0].TrimEnd('/') }
  $subdomain = $null
  if (-not $workerUrl) {
    $subdomain = (Invoke-CfApi 'GET' "/accounts/$accountId/workers/subdomain").subdomain
    if ($subdomain) { $workerUrl = "https://$WorkerName.$subdomain.workers.dev" }
  }
  if (-not $workerUrl) {
    $subdomain = (Invoke-CfApi 'GET' "/accounts/$accountId/workers/subdomain").subdomain
    if (-not $subdomain) { Fail 'Worker deployed but workers.dev subdomain not found; enable Workers & Pages -> Subdomain in the Cloudflare dashboard and retry.' }
    $workerUrl = "https://$WorkerName.$subdomain.workers.dev"
  }
  Set-Content -Path $workerUrlFile -Value $workerUrl -NoNewline -Encoding ASCII
  Write-Output "      deployed: $workerUrl"

  Write-Output "[2/4] Setting Worker secrets..."
  $secretMap = @{ GEMINI_API_KEY = $geminiKey; PROXY_TOKEN = $workerToken }
  $monitorTokenFile = Join-Path $repoRoot '.local\monitor-token.txt'
  if (Test-Path $monitorTokenFile) {
    $monitorToken = (Get-Content $monitorTokenFile -Raw).Trim()
    if ($monitorToken) {
      $secretMap['MONITOR_TOKEN'] = $monitorToken
      $secretMap['MONITOR_URL'] = 'https://co542363.tw1.ru/battlecity/api/monitoring?action=report&period=week'
    }
  }
  [System.IO.File]::WriteAllText($secretsFile, ($secretMap | ConvertTo-Json -Compress), (New-Object System.Text.UTF8Encoding($false)))
  Push-Location $WorkerDir
  try {
    $res = Invoke-Native $wranglerExe ($wranglerPrefix + @('secret', 'bulk', $secretsFile))
    $secretOut = $res.Output
    if ($res.Code -ne 0) { Fail "wrangler secret bulk failed (exit $($res.Code)): $secretOut" }
  } finally {
    Pop-Location
    Remove-Item $secretsFile -Force -ErrorAction SilentlyContinue
  }
  Write-Output '      secrets GEMINI_API_KEY and PROXY_TOKEN uploaded (plus MONITOR_TOKEN/MONITOR_URL when .local\monitor-token.txt exists)'

  Write-Output "[3/4] Verifying Worker..."
  $health = $null
  for ($i = 0; $i -lt 6 -and -not $health; $i++) {
    try {
      $r = Invoke-WebRequest -UseBasicParsing -Uri "$workerUrl/health" -TimeoutSec 20
      $health = $r.Content | ConvertFrom-Json
    } catch { Start-Sleep -Seconds 2 }
  }
  if (-not $health -or -not $health.ok) { Fail "Worker health check failed at $workerUrl/health" }

  $unauthCode = 0
  try {
    Invoke-WebRequest -UseBasicParsing -Uri "$workerUrl/v1/chat/completions" -Method Post -ContentType 'application/json' -Body '{}' -TimeoutSec 20 | Out-Null
  } catch {
    if ($_.Exception.Response) { $unauthCode = [int]$_.Exception.Response.StatusCode }
  }
  if ($unauthCode -ne 401) { Fail "Worker should reject requests without token with 401, got $unauthCode" }

  $chatBody = @{
    model = 'gemini-3.5-flash-lite'
    messages = @(@{ role = 'user'; content = 'Reply with only: ok' })
    max_tokens = 16
    temperature = 0.2
  } | ConvertTo-Json -Depth 5 -Compress
  $chatResp = $null
  $lastErr = ''
  for ($i = 0; $i -lt 4 -and -not $chatResp; $i++) {
    try {
      $chatResp = Invoke-WebRequest -UseBasicParsing -Uri "$workerUrl/v1/chat/completions" -Method Post -Headers @{ Authorization = "Bearer $workerToken" } -ContentType 'application/json' -Body $chatBody -TimeoutSec 60
    } catch {
      $lastErr = $_.Exception.Message
      Start-Sleep -Milliseconds 800
    }
  }
  if (-not $chatResp) { Fail "Worker chat test failed: $lastErr" }
  $chatJson = $chatResp.Content | ConvertFrom-Json
  if (-not $chatJson.choices -or -not $chatJson.choices[0].message.content) { Fail "Worker chat returned no content: $($chatResp.Content.Substring(0, [Math]::Min(300, $chatResp.Content.Length)))" }
  Write-Output "      health ok, auth guard 401 ok, Gemini reply: $($chatJson.choices[0].message.content.Trim())"

  Write-Output "[4/4] Configuring BattleCity..."
  if ($UpdateHostConfig) {
    $php = 'C:\Users\elysi\AppData\Local\Microsoft\WinGet\Packages\PHP.PHP.NTS.8.4_Microsoft.Winget.Source_8wekyb3d8bbwe\php.exe'
    if (-not (Test-Path $php)) { Fail "PHP CLI not found at $php" }
    $removeGo = [bool]$RemoveGoProvider
    $providerUrl = "$workerUrl/v1/chat/completions"
    $providerModel = 'gemini-3.5-flash-lite'

    # Local config.php
    $localCfgPath = Join-Path $repoRoot 'api\config.php'
    if (Test-Path $localCfgPath) {
      $localScript = Join-Path ([System.IO.Path]::GetTempPath()) ("bc-local-provider-" + $workerToken.Substring(0, 8) + '.php')
      $localPhp = @'
<?php
$path = '__PATH__';
$cfg = require $path;
$providers = $cfg['map_ai']['providers'] ?? [];
$providers = array_values(array_filter($providers, fn($p) => ($p['name'] ?? '') !== 'gemini-proxy'));
if (__REMOVE_GO__) { $providers = array_values(array_filter($providers, fn($p) => ($p['name'] ?? '') !== 'opencode-go')); }
array_unshift($providers, ['name' => 'gemini-proxy', 'url' => '__URL__', 'key' => '__KEY__', 'model' => '__MODEL__', 'timeout' => 50, 'attempts' => 2, 'max_tokens' => 1500, 'temperature' => 0.9]);
$cfg['map_ai'] = ['providers' => $providers];
file_put_contents($path, "<?php\n// Local development config. Git-ignored.\nreturn " . var_export($cfg, true) . ";\n");
echo implode(', ', array_map(fn($p) => $p['name'] . (($p['key'] ?? '') !== '' ? '(key)' : '(empty)'), $providers)) . "\n";
'@
      $localPhp = $localPhp.Replace('__PATH__', (PhpEscape $localCfgPath)).Replace('__URL__', (PhpEscape $providerUrl)).Replace('__KEY__', (PhpEscape $workerToken)).Replace('__MODEL__', $providerModel).Replace('__REMOVE_GO__', $(if ($removeGo) { 'true' } else { 'false' }))
      [System.IO.File]::WriteAllText($localScript, $localPhp, (New-Object System.Text.UTF8Encoding($false)))
      try {
        $localOut = & $php $localScript 2>&1 | Out-String
        if ($LASTEXITCODE -ne 0) { Fail "local config update failed: $localOut" }
        Write-Output "      local api/config.php providers: $($localOut.Trim())"
      } finally { Remove-Item $localScript -Force -ErrorAction SilentlyContinue }
    }

    # Host config.php over FTP
    $vars = @{}
    Get-Content $ftpEnvFile | Where-Object { $_ -match '=' -and $_ -notmatch '^\s*#' } | ForEach-Object { $k,$v = $_ -split '=',2; $vars[$k.Trim()] = $v.Trim().Trim('"').Trim("'") }
    $ftpUser = $vars['FTP_USER']; $ftpPass = $vars['FTP_PASSWORD']
    function New-FtpRequest([string]$url, [string]$method) {
      $r = [System.Net.FtpWebRequest]::Create($url)
      $r.Method = $method; $r.Credentials = New-Object System.Net.NetworkCredential($ftpUser, $ftpPass)
      $r.UseBinary = $true; $r.UsePassive = $true; $r.KeepAlive = $false; $r.Timeout = 30000
      return $r
    }
    $base = 'ftp://co542363.tw1.ru/public_html/battlecity/'
    $ts = Get-Date -Format 'yyyyMMdd-HHmmss'
    $dl = New-FtpRequest ($base + 'api/config.php') ([System.Net.WebRequestMethods+Ftp]::DownloadFile)
    $resp = $dl.GetResponse()
    $fs = [System.IO.File]::Create((Join-Path $localDir "host-config-backup-$ts.php"))
    $resp.GetResponseStream().CopyTo($fs); $fs.Close(); $resp.Close()

    $apiToken = [guid]::NewGuid().ToString('N')
    $upgradeName = "_cfproxy_$($apiToken.Substring(0, 8)).php"
    $upgradePhp = @'
<?php
declare(strict_types=1);
if (!hash_equals('__TOKEN__', (string)($_GET['t'] ?? ''))) { http_response_code(403); exit('forbidden'); }
header('Content-Type: application/json');
try {
    $configPath = __DIR__ . '/config.php';
    $cfg = require $configPath;
    $providers = $cfg['map_ai']['providers'] ?? [];
    $providers = array_values(array_filter($providers, fn($p) => ($p['name'] ?? '') !== 'gemini-proxy'));
    if (__REMOVE_GO__) { $providers = array_values(array_filter($providers, fn($p) => ($p['name'] ?? '') !== 'opencode-go')); }
    array_unshift($providers, ['name' => 'gemini-proxy', 'url' => '__URL__', 'key' => '__KEY__', 'model' => '__MODEL__', 'timeout' => 50, 'attempts' => 2, 'max_tokens' => 1500, 'temperature' => 0.9]);
    $cfg['map_ai'] = ['providers' => $providers];
    $php = "<?php\n// BattleCity host config (updated __DATE__). Do not commit.\nreturn " . var_export($cfg, true) . ";\n";
    $tmp = $configPath . '.new';
    file_put_contents($tmp, $php);
    $check = include $tmp;
    if (!is_array($check)) throw new RuntimeException('generated config invalid');
    if (!rename($tmp, $configPath)) throw new RuntimeException('cannot replace config');
    if (function_exists('opcache_invalidate')) { @opcache_invalidate($configPath, true); }
    echo json_encode(['ok' => true, 'providers' => array_map(fn($p) => $p['name'] . (($p['key'] ?? '') !== '' ? '(key)' : '(empty)'), $providers)]);
} catch (Throwable $e) { http_response_code(500); echo json_encode(['ok' => false, 'error' => $e->getMessage()]); }
'@
    $upgradePhp = $upgradePhp.Replace('__TOKEN__', $apiToken).Replace('__URL__', (PhpEscape $providerUrl)).Replace('__KEY__', (PhpEscape $workerToken)).Replace('__MODEL__', $providerModel).Replace('__REMOVE_GO__', $(if ($removeGo) { 'true' } else { 'false' })).Replace('__DATE__', (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd HH:mm:ss') + ' UTC')
    $upgradeFile = Join-Path ([System.IO.Path]::GetTempPath()) $upgradeName
    [System.IO.File]::WriteAllText($upgradeFile, $upgradePhp, (New-Object System.Text.UTF8Encoding($false)))
    $remote = "$base$upgradeName"
    $tempRemote = "$remote.new"
    try {
      $bytes = [System.IO.File]::ReadAllBytes($upgradeFile)
      $up = New-FtpRequest $tempRemote ([System.Net.WebRequestMethods+Ftp]::UploadFile)
      $up.ContentLength = $bytes.Length
      $stream = $up.GetRequestStream(); $stream.Write($bytes, 0, $bytes.Length); $stream.Close(); $up.GetResponse().Close()
      try { $delOld = New-FtpRequest $remote ([System.Net.WebRequestMethods+Ftp]::DeleteFile); $delOld.GetResponse().Close() } catch { }
      $rename = New-FtpRequest $tempRemote ([System.Net.WebRequestMethods+Ftp]::Rename)
      $rename.RenameTo = "/public_html/battlecity/api/$upgradeName"
      $rename.GetResponse().Close()
      $apiOut = $null; $lastErr = ''
      for ($i = 0; $i -lt 5 -and -not $apiOut; $i++) {
        try { $apiOut = (Invoke-WebRequest -UseBasicParsing -Uri "https://co542363.tw1.ru/battlecity/api/${upgradeName}?t=$apiToken" -TimeoutSec 40).Content } catch { $lastErr = $_.Exception.Message; Start-Sleep -Milliseconds 600 }
      }
      if (-not $apiOut) { Fail "host config update failed: $lastErr" }
      $apiJson = $apiOut | ConvertFrom-Json
      if (-not $apiJson.ok) { Fail "host config update failed: $($apiJson.error)" }
      Write-Output "      host api/config.php providers: $($apiJson.providers -join ', ')"
    } finally {
      try { $del = New-FtpRequest $remote ([System.Net.WebRequestMethods.Ftp]::DeleteFile); $del.GetResponse().Close() } catch { }
      Remove-Item $upgradeFile -Force -ErrorAction SilentlyContinue
    }
  } else {
    Write-Output "      skipped API config update (pass -UpdateHostConfig to wire the gemini-proxy provider)"
  }
} finally {
  Remove-Item $secretsFile -Force -ErrorAction SilentlyContinue
  if ($null -ne $oldEnv.token) { $env:CLOUDFLARE_API_TOKEN = $oldEnv.token } else { Remove-Item Env:CLOUDFLARE_API_TOKEN -ErrorAction SilentlyContinue }
  if ($null -ne $oldEnv.account) { $env:CLOUDFLARE_ACCOUNT_ID = $oldEnv.account } else { Remove-Item Env:CLOUDFLARE_ACCOUNT_ID -ErrorAction SilentlyContinue }
  if ($null -ne $oldEnv.metrics) { $env:WRANGLER_SEND_METRICS = $oldEnv.metrics } else { Remove-Item Env:WRANGLER_SEND_METRICS -ErrorAction SilentlyContinue }
  if ($null -ne $oldEnv.ci) { $env:CI = $oldEnv.ci } else { Remove-Item Env:CI -ErrorAction SilentlyContinue }
}

Write-Output ""
Write-Output "Worker ready: $workerUrl"
Write-Output "  URL saved:   $workerUrlFile"
Write-Output "  token saved: $workerTokenFile (keep private)"
Write-Output "Next: configure the BattleCity API provider gemini-proxy with this URL and token, or rerun with -UpdateHostConfig."
