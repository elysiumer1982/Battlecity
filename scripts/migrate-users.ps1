# Moves BattleCity users, scores and (optionally) active sessions from the old host to the new one.
#
# Prerequisites:
#   - the new host is already installed with scripts/install-hosting.ps1 (database schema exists);
#   - migrate.env is filled in (copy migrate.env.example) and is git-ignored.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts\migrate-users.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\migrate-users.ps1 -DryRun
#   powershell -ExecutionPolicy Bypass -File scripts\migrate-users.ps1 -SkipTokens
#
# The script uploads a temporary token-protected exporter to the old host, downloads a JSON backup
# into .local\migration-backup-<timestamp>.json, uploads a temporary importer to the new host,
# sends the backup gzip-compressed, and deletes both temporary scripts in finally. Re-running is
# safe: existing usernames are updated in place, duplicate scores are skipped.
param(
  [string]$ConfigFile = (Join-Path (Split-Path -Parent $PSScriptRoot) 'migrate.env'),
  [switch]$DryRun,
  [switch]$SkipTokens
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$repoRoot = Split-Path -Parent $PSScriptRoot
$templateDir = Join-Path $PSScriptRoot 'hosting'
$exportTemplate = Join-Path $templateDir 'export-data.php'
$importTemplate = Join-Path $templateDir 'import-data.php'

function Fail([string]$message) { throw $message }

function Read-EnvFile([string]$path) {
  if (-not (Test-Path $path)) { Fail "Config file not found: $path (copy migrate.env.example to migrate.env and fill it in)" }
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

function Read-Endpoint($cfg, [string]$prefix) {
  $hostName = Require-Key $cfg "${prefix}_FTP_HOST"
  $user = Require-Key $cfg "${prefix}_FTP_USER"
  $pass = Require-Key $cfg "${prefix}_FTP_PASSWORD"
  $publicUrl = (Require-Key $cfg "${prefix}_PUBLIC_URL").TrimEnd('/')
  $remoteDir = if ($cfg.ContainsKey("${prefix}_FTP_REMOTE_DIR") -and $cfg["${prefix}_FTP_REMOTE_DIR"]) { $cfg["${prefix}_FTP_REMOTE_DIR"] } else { '/public_html/battlecity' }
  if (-not $remoteDir.StartsWith('/')) { $remoteDir = '/' + $remoteDir }
  $remoteDir = $remoteDir.TrimEnd('/')
  $port = 21
  if ($cfg.ContainsKey("${prefix}_FTP_PORT") -and $cfg["${prefix}_FTP_PORT"]) { $port = [int]$cfg["${prefix}_FTP_PORT"] }
  return @{
    Host = $hostName
    Port = $port
    User = $user
    Pass = $pass
    RemoteDir = $remoteDir
    PublicUrl = $publicUrl
    Passive = -not ($cfg.ContainsKey("${prefix}_FTP_PASSIVE") -and $cfg["${prefix}_FTP_PASSIVE"] -match '^(0|false|no)$')
    Tls = ($cfg.ContainsKey("${prefix}_FTP_TLS") -and $cfg["${prefix}_FTP_TLS"] -match '^(1|true|yes)$')
  }
}

function New-FtpRequest($ftp, [string]$url, [string]$method) {
  $r = [System.Net.FtpWebRequest]::Create($url)
  $r.Method = $method
  $r.Credentials = New-Object System.Net.NetworkCredential($ftp.User, $ftp.Pass)
  $r.UseBinary = $true
  $r.UsePassive = $ftp.Passive
  $r.EnableSsl = $ftp.Tls
  $r.KeepAlive = $false
  $r.Timeout = 30000
  return $r
}

function Get-FtpBase($ftp) { return "ftp://$($ftp.Host):$($ftp.Port)" }

function Upload-FtpBytes($ftp, [string]$relPath, [byte[]]$bytes) {
  $url = (Get-FtpBase $ftp) + $ftp.RemoteDir + '/' + $relPath
  $up = New-FtpRequest $ftp $url ([System.Net.WebRequestMethods+Ftp]::UploadFile)
  $up.ContentLength = $bytes.Length
  $stream = $up.GetRequestStream()
  $stream.Write($bytes, 0, $bytes.Length)
  $stream.Close()
  $up.GetResponse().Close()
}

function Remove-FtpFileSafe($ftp, [string]$relPath) {
  try {
    $url = (Get-FtpBase $ftp) + $ftp.RemoteDir + '/' + $relPath
    $req = New-FtpRequest $ftp $url ([System.Net.WebRequestMethods+Ftp]::DeleteFile)
    $req.GetResponse().Close()
    return $true
  } catch { return $false }
}

function Invoke-WithRetry([scriptblock]$action, [string]$what, [int]$attempts = 5) {
  $lastError = $null
  for ($i = 1; $i -le $attempts; $i++) {
    try { return & $action }
    catch {
      $lastError = $_
      Start-Sleep -Milliseconds (500 * $i)
    }
  }
  Fail "$what failed after $attempts attempts: $($lastError.Exception.Message)"
}

function Get-JsonUrl([string]$url, [string]$what) {
  return Invoke-WithRetry {
    $resp = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 120
    return ($resp.Content | ConvertFrom-Json)
  } $what 5
}

$cfg = Read-EnvFile $ConfigFile
$old = Read-Endpoint $cfg 'OLD'
$new = Read-Endpoint $cfg 'NEW'
$includeTokens = -not $SkipTokens
if ($cfg.ContainsKey('MIGRATE_TOKENS') -and $cfg['MIGRATE_TOKENS'] -match '^(0|false|no)$') { $includeTokens = $false }
if (-not (Test-Path $exportTemplate)) { Fail "Exporter template missing: $exportTemplate" }
if (-not (Test-Path $importTemplate)) { Fail "Importer template missing: $importTemplate" }

Write-Output "BattleCity user migration"
Write-Output "  from:      $($old.PublicUrl) (FTP $($old.Host):$($old.Port)$($old.RemoteDir))"
Write-Output "  to:        $($new.PublicUrl) (FTP $($new.Host):$($new.Port)$($new.RemoteDir))"
Write-Output "  sessions:  $(if ($includeTokens) { 'active tokens copied' } else { 'not copied (users sign in again)' })"

if ($DryRun) {
  Write-Output "Dry run: exporter and importer templates found; nothing was sent to either host."
  Write-Output "  would export bc_users, bc_scores$(if ($includeTokens) { ', active bc_tokens' }), bc_migrations from the old host"
  Write-Output "  would save .local\migration-backup-<timestamp>.json locally"
  Write-Output "  would import gzip-compressed JSON into the new host and report counts + health + top scores"
  exit 0
}

$runId = [guid]::NewGuid().ToString('N').Substring(0, 10)
$token = [guid]::NewGuid().ToString('N')
$exportName = "_export_$runId.php"
$importName = "_import_$runId.php"
$exportRel = "api/$exportName"
$importRel = "api/$importName"
$exportUploaded = $false
$importUploaded = $false
$tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("bc-migrate-" + $runId)
New-Item -ItemType Directory -Force -Path $tempDir | Out-Null

try {
  Write-Output "[1/4] Exporting data from the old host..."
  $exportPhp = [System.IO.File]::ReadAllText($exportTemplate).Replace('__TOKEN__', $token)
  $exportBytes = [System.Text.Encoding]::UTF8.GetBytes($exportPhp)
  Invoke-WithRetry { Upload-FtpBytes $old $exportRel $exportBytes; return $true } "upload exporter to old host" 3 | Out-Null
  $exportUploaded = $true

  $tokensParam = if ($includeTokens) { '1' } else { '0' }
  $exportUrl = "$($old.PublicUrl)/$exportRel?t=$token&tokens=$tokensParam"
  $exportResp = Invoke-WithRetry {
    $resp = Invoke-WebRequest -UseBasicParsing -Uri $exportUrl -TimeoutSec 180
    return $resp.Content
  } 'download export from old host' 5
  $export = $exportResp | ConvertFrom-Json
  if (-not $export.ok) { Fail "exporter failed: $($export.error)" }
  Remove-FtpFileSafe $old $exportRel | Out-Null
  if ($exportUploaded) { $exportUploaded = $false }

  $counts = @{ users = 0; scores = 0; tokens = 0; migrations = 0 }
  if ($export.tables.bc_users) { $counts.users = @($export.tables.bc_users).Count }
  if ($export.tables.bc_scores) { $counts.scores = @($export.tables.bc_scores).Count }
  if ($export.tables.bc_tokens) { $counts.tokens = @($export.tables.bc_tokens).Count }
  if ($export.tables.bc_migrations) { $counts.migrations = @($export.tables.bc_migrations).Count }
  Write-Output "      exported $($counts.users) users, $($counts.scores) scores, $($counts.tokens) active tokens, $($counts.migrations) migration rows"

  $backupDir = Join-Path $repoRoot '.local'
  New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
  $backupPath = Join-Path $backupDir ("migration-backup-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + ".json")
  [System.IO.File]::WriteAllText($backupPath, [string]$exportResp, (New-Object System.Text.UTF8Encoding($false)))
  Write-Output "      backup saved: $backupPath (private: contains password hashes and tokens)"

  Write-Output "[2/4] Uploading importer to the new host..."
  $importPhp = [System.IO.File]::ReadAllText($importTemplate).Replace('__TOKEN__', $token)
  $importBytes = [System.Text.Encoding]::UTF8.GetBytes($importPhp)
  Invoke-WithRetry { Upload-FtpBytes $new $importRel $importBytes; return $true } "upload importer to new host" 3 | Out-Null
  $importUploaded = $true

  Write-Output "[3/4] Importing compressed data into the new host..."
  $rawBytes = [System.Text.Encoding]::UTF8.GetBytes([string]$exportResp)
  $gzPath = Join-Path $tempDir 'payload.json.gz'
  $mem = New-Object System.IO.MemoryStream
  $gz = New-Object System.IO.Compression.GZipStream($mem, [System.IO.Compression.CompressionLevel]::Optimal)
  $gz.Write($rawBytes, 0, $rawBytes.Length)
  $gz.Close()
  [System.IO.File]::WriteAllBytes($gzPath, $mem.ToArray())
  $ms = $mem.ToArray()
  $importUrl = "$($new.PublicUrl)/$importRel?t=$token"
  $importText = Invoke-WithRetry {
    $out = & curl.exe -sS --max-time 180 -X POST -H "Content-Type: application/json" -H "Content-Encoding: gzip" --data-binary "@$gzPath" $importUrl 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($out)) { throw "curl failed ($LASTEXITCODE): $out" }
    return $out
  } 'import data into new host' 4
  $import = $importText | ConvertFrom-Json
  if (-not $import.ok) { Fail "importer failed: $($import.error)" }
  Write-Output "      users inserted: $($import.users_inserted), updated: $($import.users_updated)"
  Write-Output "      scores inserted: $($import.scores_inserted), already present: $($import.scores_skipped)"
  Write-Output "      tokens inserted: $($import.tokens_inserted), custom maps inserted: $($import.custom_maps_inserted), migration rows copied: $($import.migrations_copied)"

  Write-Output "[4/4] Verifying the new host..."
  $health = Invoke-WithRetry {
    $resp = Invoke-WebRequest -UseBasicParsing -Uri "$($new.PublicUrl)/api/health" -TimeoutSec 30
    return ($resp.Content | ConvertFrom-Json)
  } 'health check on new host' 5
  if (-not $health.ok -or -not $health.db) { Fail "health check failed on the new host" }
  $board = Invoke-WithRetry {
    $resp = Invoke-WebRequest -UseBasicParsing -Uri "$($new.PublicUrl)/api/scores?limit=5" -TimeoutSec 30
    return ($resp.Content | ConvertFrom-Json)
  } 'leaderboard check on new host' 5
  Write-Output "      health ok; top scores on the new host:"
  foreach ($row in @($board.scores)) {
    Write-Output ("        {0,-20} {1,7}  stage {2}" -f $row.username, $row.score, $row.stage)
  }

  Write-Output ""
  Write-Output "Migration finished. Keep the backup until the new host is verified: $backupPath"
} finally {
  if ($exportUploaded) {
    if (Remove-FtpFileSafe $old $exportRel) { Write-Output "Removed temporary exporter from the old host" }
    else { Write-Warning "Temporary exporter $exportRel is still on the old host; delete it manually!" }
  }
  if ($importUploaded) {
    if (Remove-FtpFileSafe $new $importRel) { Write-Output "Removed temporary importer from the new host" }
    else { Write-Warning "Temporary importer $importRel is still on the new host; delete it manually!" }
  }
  Remove-Item -Recurse -Force $tempDir -ErrorAction SilentlyContinue
}
