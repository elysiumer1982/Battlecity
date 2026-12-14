# Local deploy: serves web/ with the PHP built-in server on localhost.
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts\deploy-local.ps1           # start
#   powershell -ExecutionPolicy Bypass -File scripts\deploy-local.ps1 -Stop     # stop
param(
  [int]$Port = 8090,
  [string]$Php = 'C:\Users\elysi\AppData\Local\Microsoft\WinGet\Packages\PHP.PHP.NTS.8.4_Microsoft.Winget.Source_8wekyb3d8bbwe\php.exe',
  [switch]$Stop
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$web = Join-Path $root 'web'
$state = Join-Path $root '.local'
$pidFile = Join-Path $state 'php-server.pid'
$url = "http://localhost:$Port/"

function Stop-Server {
  if (Test-Path $pidFile) {
    $procId = [int](Get-Content $pidFile)
    if (Get-Process -Id $procId -ErrorAction SilentlyContinue) {
      Stop-Process -Id $procId -Force
      Write-Output "stopped PHP server (pid $procId)"
    }
    Remove-Item $pidFile -Force
  } else {
    Write-Output 'no PID file; nothing to stop'
  }
}

if ($Stop) {
  Stop-Server
  exit 0
}

if (-not (Test-Path $Php)) { throw "PHP not found: $Php" }
if (-not (Test-Path (Join-Path $web 'index.html'))) { throw "web/index.html missing in $web" }
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
  throw "port $Port is already in use; run with -Stop or choose -Port"
}

New-Item -ItemType Directory -Force -Path $state | Out-Null
if (-not (Test-Path (Join-Path $state 'php-server.in.txt'))) { New-Item -ItemType File -Path (Join-Path $state 'php-server.in.txt') | Out-Null }
$router = Join-Path $PSScriptRoot 'dev-router.php'
$proc = Start-Process -FilePath $Php -ArgumentList @('-S', "127.0.0.1:$Port", '-t', $web, $router) `
  -WorkingDirectory $root -WindowStyle Hidden -PassThru `
  -RedirectStandardInput (Join-Path $state 'php-server.in.txt') `
  -RedirectStandardError (Join-Path $state 'php-server.err.log') `
  -RedirectStandardOutput (Join-Path $state 'php-server.out.log')
Set-Content -Path $pidFile -Value $proc.Id

$ok = $false
for ($i = 0; $i -lt 20 -and -not $ok; $i++) {
  Start-Sleep -Milliseconds 500
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 3
    $ok = ($r.StatusCode -eq 200)
  } catch { }
}
if (-not $ok) {
  Stop-Server
  throw "server did not answer on $url; see .local\php-server.err.log"
}
Write-Output "BattleCity is running at $url (pid $($proc.Id)); API at ${url}api/health"
