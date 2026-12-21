# API smoke test against a running local server (scripts/deploy-local.ps1).
# Usage: powershell -ExecutionPolicy Bypass -File scripts\api-smoke.ps1 [-Base http://localhost:8090/api]
param([string]$Base = 'http://localhost:8090/api')

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$failures = 0

function Call([string]$method, [string]$path, $body = $null, [string]$token = '') {
  $args = @{ Method = $method; Uri = "$Base$path"; UseBasicParsing = $true; ContentType = 'application/json'; DisableKeepAlive = $true; TimeoutSec = 30 }
  if ($null -ne $body) { $args.Body = ($body | ConvertTo-Json -Depth 8 -Compress) }
  if ($token) { $args.Headers = @{ Authorization = "Bearer $token" } }
  for ($attempt = 1; $attempt -le 8; $attempt++) {
    try {
      $r = Invoke-WebRequest @args
      $text = [string]$r.Content
      if (-not $text) { throw 'empty response body' }
      return @{ status = [int]$r.StatusCode; body = ($text | ConvertFrom-Json) }
    } catch {
      $resp = $_.Exception.Response
      if ($null -ne $resp) {
        $status = [int]$resp.StatusCode
        $text = ''
        try {
          $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
          $text = $reader.ReadToEnd()
        } catch { $text = '' }
        if ($status -ge 400) {
          $parsed = $null
          if ($text) { try { $parsed = ($text | ConvertFrom-Json) } catch { $parsed = $null } }
          return @{ status = $status; body = $parsed }
        }
      }
      if ($attempt -eq 8) { throw }
      Start-Sleep -Milliseconds 500
    }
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
$genEmpty = Call POST '/maps/custom/generate' @{ description = '   ' }
Expect 'custom map AI generation with empty description is rejected (422)' ($genEmpty.status -eq 422) "status=$($genEmpty.status)"
$genLong = Call POST '/maps/custom/generate' @{ description = ('x' * 501) }
Expect 'custom map AI generation with description above 500 chars is rejected (422)' ($genLong.status -eq 422) "status=$($genLong.status)"
$badMap = Call POST '/maps/custom' @{ title = 'bad'; rows = @('.............') } $token
Expect 'invalid custom map is rejected (422)' ($badMap.status -eq 422) "status=$($badMap.status)"
$badRates = Call POST '/maps/custom' @{ title = 'bad rates'; rows = $mapRows; bonusRates = @{ star = 90; helmet = 20; clock = 3; grenade = 3; shovel = 3; life = 3; frost = 3; melt = 3 } } $token
Expect 'custom map bonusRates total above 100 is rejected (422)' ($badRates.status -eq 422) "status=$($badRates.status)"
$badRateType = Call POST '/maps/custom' @{ title = 'bad rate type'; rows = $mapRows; bonusRates = @{ star = 1.5; helmet = 3; clock = 3; grenade = 3; shovel = 3; life = 3; frost = 3; melt = 3 } } $token
Expect 'non-integer custom map bonusRates is rejected (422)' ($badRateType.status -eq 422) "status=$($badRateType.status)"
$badLifetime = Call POST '/maps/custom' @{ title = 'bad lifetime'; rows = $mapRows; bonusLifetime = 0 } $token
Expect 'custom map bonusLifetime out of range is rejected (422)' ($badLifetime.status -eq 422) "status=$($badLifetime.status)"
$badSpawn = Call POST '/maps/custom' @{ title = 'bad spawn'; rows = $mapRows; bonusSpawns = @(,@(0,0)) } $token
Expect 'custom map bonusSpawns on locked spawn tile is rejected (422)' ($badSpawn.status -eq 422) "status=$($badSpawn.status)"
$badEnemies = Call POST '/maps/custom' @{ title = 'bad enemies'; rows = $mapRows; enemyCounts = @{ basic = 0; fast = 0; armor = 0 } } $token
Expect 'custom map enemyCounts total zero is rejected (422)' ($badEnemies.status -eq 422) "status=$($badEnemies.status)"
$bonusRates = @{ star = 20; helmet = 10; clock = 5; grenade = 5; shovel = 5; life = 5; frost = 5; melt = 5 }
$bonusSpawns = @(@(1,1), @(12,10))
$enemyCounts = @{ basic = 3; fast = 2; armor = 1; armata = 2 }
$upload = Call POST '/maps/custom' @{ title = 'Smoke test map'; author = 'ignored'; rows = $mapRows; bonusRates = $bonusRates; bonusSpawns = $bonusSpawns; bonusLifetime = 45; enemyCounts = $enemyCounts } $token
Expect 'custom map upload is attributed to signed-in user with all settings (201)' ($upload.status -eq 201 -and $upload.body.map.author -eq $user -and $upload.body.map.mine -eq $true -and $upload.body.map.rows.Count -eq 17 -and $upload.body.map.rows[16] -eq '......E......' -and $upload.body.map.bonusRates.star -eq 20 -and $upload.body.map.bonusRates.helmet -eq 10 -and $upload.body.map.bonusLifetime -eq 45 -and $upload.body.map.bonusSpawns.Count -eq 2 -and $upload.body.map.bonusSpawns[0][0] -eq 1 -and $upload.body.map.bonusSpawns[1][1] -eq 10 -and $upload.body.map.enemyCounts.basic -eq 3 -and $upload.body.map.enemyCounts.fast -eq 2 -and $upload.body.map.enemyCounts.armor -eq 1 -and $upload.body.map.enemyCounts.armata -eq 2) "status=$($upload.status) author=$($upload.body.map.author)"
$listAfter = Call GET '/maps/custom?limit=30'
$foundMap = @($listAfter.body.maps | Where-Object { $_.id -eq $upload.body.map.id })
Expect 'uploaded custom map appears in community list with settings and mine=false for guests' ($listAfter.status -eq 200 -and $foundMap.Count -eq 1 -and $foundMap[0].title -eq 'Smoke test map' -and $foundMap[0].mine -eq $false -and $foundMap[0].bonusRates.star -eq 20 -and $foundMap[0].bonusRates.melt -eq 5 -and $foundMap[0].bonusLifetime -eq 45 -and $foundMap[0].bonusSpawns.Count -eq 2 -and $foundMap[0].enemyCounts.basic -eq 3 -and $foundMap[0].enemyCounts.armor -eq 1 -and $foundMap[0].enemyCounts.armata -eq 2) "status=$($listAfter.status) found=$($foundMap.Count)"
$authList = Call GET '/maps/custom?limit=30' $null $token
$foundAuth = @($authList.body.maps | Where-Object { $_.id -eq $upload.body.map.id })
Expect 'signed-in owner sees mine=true in community list' ($authList.status -eq 200 -and $foundAuth.Count -eq 1 -and $foundAuth[0].mine -eq $true) "status=$($authList.status) found=$($foundAuth.Count)"
$single = Call GET ("/maps/custom?id=" + $upload.body.map.id)
Expect 'single custom map can be fetched by id with all settings and mine=false for guests' ($single.status -eq 200 -and $single.body.map.id -eq $upload.body.map.id -and $single.body.map.rows.Count -eq 17 -and $single.body.map.mine -eq $false -and $single.body.map.bonusRates.star -eq 20 -and $single.body.map.bonusLifetime -eq 45 -and $single.body.map.bonusSpawns.Count -eq 2 -and $single.body.map.enemyCounts.fast -eq 2) "status=$($single.status)"
$singleAuth = Call GET ("/maps/custom?id=" + $upload.body.map.id) $null $token
Expect 'single custom map reports mine=true to its owner' ($singleAuth.status -eq 200 -and $singleAuth.body.map.mine -eq $true) "status=$($singleAuth.status)"
$defaultUpload = Call POST '/maps/custom' @{ title = 'Smoke default map'; rows = $mapRows } $token
Expect 'custom map defaults bonus lifetime, spawns and enemy counts (201)' ($defaultUpload.status -eq 201 -and $defaultUpload.body.map.bonusLifetime -eq 24 -and @($defaultUpload.body.map.bonusSpawns).Count -eq 0 -and $defaultUpload.body.map.enemyCounts.basic -eq 14 -and $defaultUpload.body.map.enemyCounts.fast -eq 4 -and $defaultUpload.body.map.enemyCounts.armor -eq 2 -and $defaultUpload.body.map.enemyCounts.armata -eq 0 -and $defaultUpload.body.map.bonusRates.star -eq 12) "status=$($defaultUpload.status)"
$delDefault = Call DELETE ("/maps/custom?id=" + $defaultUpload.body.map.id) $null $token
Expect 'default custom map can be deleted (200)' ($delDefault.status -eq 200) "status=$($delDefault.status)"
$missing = Call GET '/maps/custom?id=99999999'
Expect 'unknown custom map id returns 404' ($missing.status -eq 404) "status=$($missing.status)"
$delAnon = Call DELETE ("/maps/custom?id=" + $upload.body.map.id)
Expect 'deleting a custom map without a token is rejected (401)' ($delAnon.status -eq 401) "status=$($delAnon.status)"
$otherName = 'smoke_' + ([guid]::NewGuid().ToString('N').Substring(0, 8))
$other = Call POST '/register' @{ username = $otherName; password = $pw }
$delOther = Call DELETE ("/maps/custom?id=" + $upload.body.map.id) $null $other.body.token
Expect 'deleting another user''s custom map is rejected (404)' ($delOther.status -eq 404 -and $other.status -eq 201) "status=$($delOther.status)"
$delOwn = Call DELETE ("/maps/custom?id=" + $upload.body.map.id) $null $token
Expect 'owner can delete own custom map (200)' ($delOwn.status -eq 200 -and $delOwn.body.ok -eq $true -and $delOwn.body.deleted -eq $upload.body.map.id) "status=$($delOwn.status)"
$gone = Call GET ("/maps/custom?id=" + $upload.body.map.id)
Expect 'deleted custom map is no longer fetchable (404)' ($gone.status -eq 404) "status=$($gone.status)"

$out = Call POST '/logout' $null $token
Expect 'logout returns 200' ($out.status -eq 200)
$after = Call GET '/me' $null $token
Expect 'token is invalid after logout (401)' ($after.status -eq 401)

if ($failures -gt 0) { Write-Output "$failures check(s) failed"; exit 1 }
Write-Output 'all API checks passed'
