# API smoke test against a running local server (scripts/deploy-local.ps1).
# Usage: powershell -ExecutionPolicy Bypass -File scripts\api-smoke.ps1 [-Base http://localhost:8090/api]
param([string]$Base = 'http://localhost:8090/api')

$ErrorActionPreference = 'Stop'
$failures = 0

function Call([string]$method, [string]$path, $body = $null, [string]$token = '') {
  $args = @{ Method = $method; Uri = "$Base$path"; UseBasicParsing = $true; ContentType = 'application/json' }
  if ($null -ne $body) { $args.Body = ($body | ConvertTo-Json -Compress) }
  if ($token) { $args.Headers = @{ Authorization = "Bearer $token" } }
  try {
    $r = Invoke-WebRequest @args
    return @{ status = [int]$r.StatusCode; body = ($r.Content | ConvertFrom-Json) }
  } catch {
    $resp = $_.Exception.Response
    $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
    $text = $reader.ReadToEnd()
    return @{ status = [int]$resp.StatusCode; body = ($text | ConvertFrom-Json) }
  }
}

function Expect([string]$name, [bool]$ok, [string]$detail = '') {
  if ($ok) { Write-Output "ok    $name" } else { Write-Output "FAIL  $name $detail"; $script:failures++ }
}

$user = 'smoke_' + ([guid]::NewGuid().ToString('N').Substring(0, 8))
$pw = 'secret-pass-1'

$h = Call GET '/health'
Expect 'health returns 200 with db ok' ($h.status -eq 200 -and $h.body.db -eq $true)

$r = Call POST '/register' @{ username = $user; password = $pw }
Expect 'register creates a user (201)' ($r.status -eq 201 -and $r.body.token.Length -eq 64) "status=$($r.status)"
$token = $r.body.token

$dup = Call POST '/register' @{ username = $user; password = $pw }
Expect 'duplicate username is rejected (409)' ($dup.status -eq 409) "status=$($dup.status)"

$bad = Call POST '/register' @{ username = 'x'; password = 'short' }
Expect 'invalid username/password is rejected (422)' ($bad.status -eq 422) "status=$($bad.status)"

$wrong = Call POST '/login' @{ username = $user; password = 'wrong-password' }
Expect 'wrong password is rejected (401)' ($wrong.status -eq 401) "status=$($wrong.status)"

$ghost = Call POST '/login' @{ username = ('ghost_' + $user); password = $pw }
Expect 'unknown username is rejected (401)' ($ghost.status -eq 401) "status=$($ghost.status)"

$login = Call POST '/login' @{ username = $user; password = $pw }
Expect 'login returns a token (200)' ($login.status -eq 200 -and $login.body.token.Length -eq 64) "status=$($login.status)"
$token = $login.body.token

$me = Call GET '/me' $null $token
Expect 'me returns the signed-in user' ($me.status -eq 200 -and $me.body.user.username -eq $user) "status=$($me.status)"

$anon = Call GET '/me'
Expect 'me without token is rejected (401)' ($anon.status -eq 401)

$ok = Call POST '/scores' @{ score = 1200; stage = 2; kills = 9; result = 'gameover' } $token
Expect 'valid score is accepted (201) with a rank' ($ok.status -eq 201 -and $ok.body.rank -ge 1) "status=$($ok.status)"

$low = Call POST '/scores' @{ score = 50; stage = 1; kills = 1; result = 'gameover' } $token
Expect 'a second, lower score is accepted (201)' ($low.status -eq 201) "status=$($low.status)"

$cheat = Call POST '/scores' @{ score = 24000; stage = 1; kills = 1; result = 'gameover' } $token
Expect 'score above kills x 400 is rejected (422)' ($cheat.status -eq 422) "status=$($cheat.status)"

$badVictory = Call POST '/scores' @{ score = 100; stage = 2; kills = 60; result = 'victory' } $token
Expect 'victory outside stage 3 is rejected (422)' ($badVictory.status -eq 422) "status=$($badVictory.status)"

$noAuth = Call POST '/scores' @{ score = 100; stage = 1; kills = 1; result = 'gameover' }
Expect 'score without token is rejected (401)' ($noAuth.status -eq 401)

$board = Call GET '/scores?limit=50'
Expect 'leaderboard lists scores sorted by score' ($board.status -eq 200 -and ($board.body.scores.score | Select-Object -First 1) -ge 0)
$mine = @($board.body.scores | Where-Object { $_.username -eq $user })
Expect 'leaderboard contains the submitted score' ($mine.Count -ge 1)
Expect 'leaderboard shows one row per player with the best score' ($mine.Count -eq 1 -and $mine[0].score -eq 1200) "rows=$($mine.Count) score=$($mine[0].score)"
Expect 'leaderboard rows include a numeric rank' ($mine.Count -ge 1 -and [int]$mine[0].rank -ge 1) "rank=$($mine[0].rank)"

$search = Call GET ("/scores?username=" + $user.Substring(0, 8))
$matches = @($search.body.scores | Where-Object { $_.username -eq $user })
Expect 'leaderboard can search by login substring' ($search.status -eq 200 -and $matches.Count -eq 1 -and $matches[0].score -eq 1200 -and $search.body.username -eq $user.Substring(0, 8)) "rows=$($matches.Count)"
$ghostSearch = Call GET '/scores?username=smoke_no_such_login_xyz'
Expect 'leaderboard search returns no rows for unknown login' ($ghostSearch.status -eq 200 -and @($ghostSearch.body.scores).Count -eq 0) "rows=$(@($ghostSearch.body.scores).Count)"

$mapRows = @()
for ($i = 0; $i -lt 16; $i++) { $mapRows += '.............' }
$mapRows += '......E......'
$customList = Call GET '/maps/custom?limit=5'
Expect 'custom map list is public (200)' ($customList.status -eq 200 -and $null -ne $customList.body.maps) "status=$($customList.status)"
$badMap = Call POST '/maps/custom' @{ title = 'bad'; rows = @('.............') } $token
Expect 'invalid custom map is rejected (422)' ($badMap.status -eq 422) "status=$($badMap.status)"
$upload = Call POST '/maps/custom' @{ title = 'Smoke test map'; author = 'ignored'; rows = $mapRows } $token
Expect 'custom map upload is attributed to signed-in user (201)' ($upload.status -eq 201 -and $upload.body.map.author -eq $user -and $upload.body.map.rows.Count -eq 17 -and $upload.body.map.rows[16] -eq '......E......') "status=$($upload.status) author=$($upload.body.map.author)"
$listAfter = Call GET '/maps/custom?limit=30'
$foundMap = @($listAfter.body.maps | Where-Object { $_.id -eq $upload.body.map.id })
Expect 'uploaded custom map appears in community list' ($listAfter.status -eq 200 -and $foundMap.Count -eq 1 -and $foundMap[0].title -eq 'Smoke test map') "status=$($listAfter.status) found=$($foundMap.Count)"
$single = Call GET ("/maps/custom?id=" + $upload.body.map.id)
Expect 'single custom map can be fetched by id' ($single.status -eq 200 -and $single.body.map.id -eq $upload.body.map.id -and $single.body.map.rows.Count -eq 17) "status=$($single.status)"
$missing = Call GET '/maps/custom?id=99999999'
Expect 'unknown custom map id returns 404' ($missing.status -eq 404) "status=$($missing.status)"

$out = Call POST '/logout' $null $token
Expect 'logout returns 200' ($out.status -eq 200)
$after = Call GET '/me' $null $token
Expect 'token is invalid after logout (401)' ($after.status -eq 401)

if ($failures -gt 0) { Write-Output "$failures check(s) failed"; exit 1 }
Write-Output 'all API checks passed'
