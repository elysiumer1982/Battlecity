# BattleCity plan

Stack and rationale: [STACK_ANALYSIS.md](STACK_ANALYSIS.md). Repo: `elysiumer1982/Battlecity` (public).

Gate rule: a milestone is done only when its validation checklist passes and the change is merged to `main` through a PR.

## M1 — playable web game (3 stages)

Deliverables
- `web/index.html`, `web/js/*` ES modules, Canvas 2D, 17×13 tile grid (13 columns × 17 rows)
- player tank (move, fire, one bullet at a time), 3 enemy types (basic, fast, armor), 20 enemies per stage
- brick walls (destructible), steel walls (indestructible without Star), water, bushes, ice
- Eagle base: one hit ends the game
- power-ups: Star, Helmet, Clock, Grenade, Shovel (+ later Life, Frost, Melt)
- stage clear on 20 kills, then next stage; 3 stages total, then victory screen
- keyboard controls (arrows + Space) and on-screen touch controls
- original sprites (drawn in code) and original level data in `web/js/levels.js`
- pixel-art 16x16 tanks (player + 3 enemy types) with animated tracks, rotation,
  turret/hatch detail, damage shading; eagle base breaks into two falling halves
- synthesized WebAudio sounds (no audio files): shots, engine while moving,
  impacts, explosions, base destruction, pickups, stage start; `M` toggles mute
- particle/ring/flash effects and screen shake driven by game events

Validation
- open `web/index.html` in browser: stage 1 starts, tank moves and fires, enemies spawn and move
- destroy 20 enemies → stage 2; → stage 3; → victory screen
- Eagle hit → game over; restart works
- no console errors
- sprite sheet check: 32 tank variants built, eagle parts split, mirror symmetry exact
- 8 random-play runs: no exceptions, enemy cap holds, base destruction event and
  basedestroy → gameover sequence fire correctly; audio/fx handlers accept every event

## M2 — API and scores

- MySQL schema (`db/migrations/001_init.sql`): `bc_users`, `bc_tokens`, `bc_scores`
- `api/index.php`: `GET /api/health`, `POST /api/register`, `POST /api/login`,
  `POST /api/logout`, `GET /api/me`, `POST /api/scores`, `GET /api/scores`
- passwords with `password_hash`, bearer tokens stored as SHA-256 hashes with expiry
- server validates score bounds per stage; leaderboard keeps one best row per player
- `api/migrate.php` migration runner, `api/config.example.php`, `api/.htaccess`
- web client: sign in / register, automatic score submit on game over, top-10 board
- `scripts/api-smoke.ps1` end-to-end API test

Validation: `php -l` on all PHP files; local `php -S` run against MariaDB; API smoke script.
Result: 19/19 smoke checks pass, PHP lint clean, browser test saved a score and refreshed the board
with no console errors.

## M3 — Android APK

- Capacitor project in `android/`, loads the web client, API base URL configurable
  through the `API_BASE_URL` repository variable (`web/config.js`)
- GitHub Actions workflow: JDK 17, Android SDK, `assembleDebug` (and `assembleRelease` when signing secrets exist) on push to `main` and on tags `v*`
- tagged builds create a GitHub Release with the APK attached

Validation: CI green, APK installs on an Android device, touch controls work.

Result: CI green for `v0.1.0`–`v0.3.0`; the `v0.3.0` debug APK installs and runs on a real Android
device and the touch controls respond. The build stays debug-signed until signing secrets are added.

## M4 — deployment

- Web and API uploaded to `public_html/battlecity/` by FTP using the `.new` then rename rule
- schema applied once through a token-protected script, then the script was deleted
- smoke test: `GET /battlecity/`, `GET /battlecity/api/health`, full API smoke, browser sign-up
- rollback: first deploy, so no previous build; later deploys will keep `battlecity.prev/`

## M5 — start menu and AI co-op

- start menu drawn on the canvas: `1 PLAYER`, `2 PLAYERS (AI CO-OP)`, `HELP`
- help screens: all five power-ups and all three enemy tank types with stats and icons;
  `LEFT/RIGHT` switches pages, `ENTER/ESC` returns to the menu
- menu works with `UP/DOWN` + `ENTER/Space`, the on-screen D-pad + FIRE, and tapping/clicking
  an item; the touch controls stay usable inside the menu
- `2 PLAYERS (AI CO-OP)`: the player (yellow) is joined by an AI ally (blue) that spawns on the
  other side of the eagle, chases and shoots the nearest enemy, sidesteps walls, guards the eagle
  when the field is clear and respawns on its own with a 2 s shield; both tanks have 3 lives shown
  in the HUD, share the score and can pick up power-ups (Star/Helmet apply to the picker)
- game over / victory returns to the menu instead of restarting the same mode

Validation
- menu navigation (keyboard, tap) and both help pages render without console errors
- solo mode unchanged: one tank, lives/respawn, stage clear to stage 2/3, victory
- co-op: ally moves and fires, ally death keeps the game running and respawns after 1.2 s,
  player death pauses 1.2 s and respawns (both return with a 2 s shield), both out of lives ends
  the game, next stage keeps the ally and the remaining lives, power-up upgrades the tank that
  picked it up
- HUD shows both life counters in co-op and only the player counter in solo

## M6 — menu hub, options and play-screen chrome

- Android/mobile menu: the on-screen D-pad and FIRE buttons are hidden while the menu is open;
  they appear only in a game
- play screen: sign-in/registration, leaderboard, key hints and the vibration button are hidden;
  an EXIT button sits right above the map and returns to the menu
- menu OPTIONS screen: SOUND on/off and VIBRATION on/off (N/A where unsupported); both settings
  persist in `localStorage`; `M` and `V` still toggle them
- web cache busting: `index.html` loads `style.css?v=` and `main.js?v=` with the release version so
  a stale cached bundle cannot hide the new menu
- AI co-op partner recoloured from green to blue so it no longer looks like the green Armor enemy
- game over / victory and EXIT clear pending game events before the next run starts

## M7 — reachable enemy spawns

- level 2: steel walls enclosed the left and right enemy spawns at (0,0) and (0,12); the corner
  passages were opened (`..S.B...B.S..` / `S..BB.B.BB..S`) so all three spawns reach the field
- level 3: every spawn sat in a small pocket boxed by bricks (corners) or brick + steel (middle);
  opened the side passages and the centre channel under the middle spawn
  (`...BBB.BBB...`, `..TTT...TTT..`)
- `scripts/check-levels.mjs` floods from every enemy spawn: it fails if a spawn cannot reach every
  playable tile (treating bricks as destructible) or has fewer than 30 open tiles before shooting.
  The Android workflow runs it before building the APK.

## M8 — ice physics

- ice tiles now have inertia: a tank moving on ice keeps gliding in its travel direction for up to
  0.32 s after the input is released (about 10 px at player speed, slowing down), and a turn
  requested while still gliding is applied once the slide ends
- the same `driveTank()` helper moves the player, the AI ally and the enemies, so all three slide
  on ice; enemies on ice keep their heading until they hit something, and frozen/dead tanks reset
  cleanly on respawn
- normal ground is unchanged: releasing the direction stops the tank immediately (verified: 0 px
  drift), ice glide is ~9.9 px after release

## M9 — shell-versus-shell cancellation

- opposing bullets that meet annihilate each other: player/ally shells against enemy shells, and
  the same in reverse; a small metallic spark and ping mark the clash
- swept collision boxes cover each shell's movement during the frame so fast shells cannot pass
  through each other; same-team shells ignore each other
- CI: Gradle dependency cache, repository retry/backoff flags and Google's Maven Central mirror
  (`maven-central.storage-download.googleapis.com`) to ride out Maven Central 429s

## M10 — tank launcher icon

- Android launcher icon replaced: the yellow player tank on a dark `#0B0F14` background, rendered
  from the game's own `tankSprite("player")` pixel art at integer scales
- `android-res/` carries `ic_launcher.png` and `ic_launcher_round.png` for mdpi/hdpi/xhdpi/
  xxhdpi/xxxhdpi, transparent `ic_launcher_foreground.png` layers for the adaptive icon (108-432
  px), the `mipmap-anydpi-v26` adaptive-icon XMLs and the background colour
- CI copies `android-res/.` over the freshly generated Capacitor `res/` folder before building

## M11 — Help back row and in-game Help / Pause buttons

- Help's BACK control now uses the same style as Options: a plain yellow `BACK` label with the
  tank cursor on the left (no boxed button)
- fixed: tapping BACK in Help called `Menu.back()` whose `true` return was treated as a game mode,
  so it started a game instead of returning; tap now returns `null` and the caller checks the screen
- game screen bar above the map has three buttons: **EXIT**, **PAUSE/RESUME**, **HELP**
- **HELP** in game opens the Help pages as an overlay: game updates freeze, touch controls hide,
  engine/haptics stop; tapping BACK (or `Enter`/`Esc`) closes the overlay and resumes the same run
  (or leaves it paused if it was paused before)
- **PAUSE** toggles pause and flips its label to RESUME; `P`/`Esc` keep it in sync
- verified end-to-end with production `main.js`/`menu.js` in a DOM harness with a deterministic
  frame pump: menu Help BACK stays in menu, pause/resume freeze and resume, HELP overlay pauses
  and resumes, Esc closes it, no frame/console errors

## M12 — stage-start music

- the user-supplied `1 - Track 1.mp3` (5.18 s) is bundled as `web/audio/stage-start.mp3`; its ID3
  tags (album "Battle City", artist, etc.) were stripped with ffmpeg (`-map_metadata -1
  -id3v2_version 0 -write_id3v1 0`, stream copied, Xing header kept so the duration still reads
  5.18 s) and it plays once at the start of every stage
- the track is a plain `Audio` element with preload, so it works before WebAudio unlock; blocked
  autoplay is ignored silently
- respects the sound setting (muted skips and stops it), pauses/resumes with `PAUSE`/`HELP`
  overlays, and stops/resets when leaving to the menu

## M13 — one-command hosting installer and data migration

- `scripts/install-hosting.ps1` + `scripts/install-hosting.cmd` + `deploy.env.example`:
  reads FTP/public URL/DB settings from `deploy.env` and installs web + API + schema on a fresh host
- `scripts/hosting/install-schema.php`, `export-data.php`, `import-data.php` are committed
  templates uploaded with a random `__TOKEN__` placeholder and deleted after use; the installer
  bundles every `db/migrations/*.sql` file, applies only migrations missing from `bc_migrations`,
  and auto-discovers all `web/` and `api/` files
- uploads files atomically over FTP (`.new` then rename), generates `api/config.php` on the server
  with DB credentials and CORS origins (site origin, `https://localhost`, `capacitor://localhost`,
  `http://localhost:8090`, plus `CORS_ORIGINS`), verifies SHA-256 of public files and
  `/api/health`, runs the 19-check smoke test and deletes its `smoke_*` users, then removes the
  temporary installer in `finally`
- `scripts/migrate-users.ps1` + `migrate.env.example`: exports `bc_users`, `bc_scores`, active
  `bc_tokens` and `bc_migrations` from the old host through a temporary exporter, stores a private
  JSON backup in `.local/`, imports on the new host in one transaction (id mapping, password hash
  update for existing usernames, duplicate score skip, compressed POST), verifies health and top
  scores, deletes both temporary scripts; supports `-DryRun`, `-SkipTokens`
- optional `-UpdateApiBaseUrl` / `-ReleaseTag vX.Y.Z` update the GitHub variable and create the
  release tag for an APK pointing at the new API
- `docs/HOSTING.md` documents the whole pipeline, verification checklist and the maintenance rule
  for updating the pipeline when new features are added
- verified: DryRun plan (19 files + config + installer), `php -l` on all templates and generated
  files, installer `install`/`cleanup` against local MariaDB (tables created, smoke users deleted)

## M14 — Campaign/Survival menus and AI survival maps

- first-level menu: CAMPAIGN, SURVIVAL, HELP, OPTIONS; Campaign and Survival open a second-level
  menu with 1 PLAYER, 2 PLAYERS (AI CO-OP) and BACK
- Help now has three pages: MODES (Campaign and Survival descriptions), BONUSES, ENEMY TANKS
- Campaign keeps the 3 classic stages; Survival is endless: every stage uses a freshly generated
  13x13 map (API `POST /maps/survival`, GLM `glm-5.3-flash` via OpenCode Go with thinking disabled),
  prefetched while the current stage runs and waited on in `stageclear` if not ready yet
- prompt in `api/src/Maps.php`: legend, fixed base rows 11/12, spawn cells, brick/steel/water/
  ice/bush count limits, hard-wall reachability from every spawn to all non-S/W/E tiles, open area
  of 20+ tiles around each spawn, a valid example and strict `{"rows":[...]}` JSON; random theme
  (12), seed and difficulty are injected per request
- output pipeline: extract JSON → repair minor violations (fixed rows/spawns, trim over-limit
  terrain, add missing minimum bricks/steel where reachability stays valid) → strict validator →
  retry with error feedback → procedural fallback map; live tests: 4/4 AI maps valid in
  2.6-6.4 s, 40 fallback maps valid and unique in 77 ms
- validated maps are checked again client-side (`web/js/mapgen.js`); `web/js/survival.js` falls
  back to a local generator when the API is unreachable or slow (>15 s), so Survival also works
  offline in the APK
- MCP server `api/mcp.php` (stateless Streamable HTTP JSON-RPC, bearer `mcp.token`): tools
  `create_survival_map`, `validate_survival_map`, `get_map_prompt`; documented in `docs/MAPS.md`
- scores: migration `002_survival.sql` widens `kills` and adds `mode` (`campaign`/`survival`);
  API validates survival runs separately (stage 1-255, kills <= stage*20, gameover only, score up
  to 2,040,000) and leaderboard returns `mode`; client submits `mode` and shows `SV<stage>`
- config/deploy: `map_ai` and `mcp` blocks in `api/config.example.php`, `MAP_AI_*` / `MCP_TOKEN`
  in `deploy.env.example` and generated `config.php`; docs updated in `docs/API.md`, `docs/MAPS.md`

## M15 — free multi-provider map generation

- `map_ai.providers` ordered provider list in `api/config.php` (Gemini, OpenRouter free GLM, Groq,
  Cerebras, optional custom legacy entry) with per-provider url/key/model/timeout/attempts/
  max_tokens/temperature/disable_thinking/body/headers; entries with empty keys are skipped
- transport/HTTP errors (429 quota, 401, timeout, DNS) skip straight to the next provider; invalid
  map output retries the same provider with validator feedback; all failures fall back to the
  procedural generator; response meta now reports `provider`, `model`, `providers_tried`, `errors`
- legacy single-provider `map_ai.{url,key,model}` configs remain supported
- `scripts/install-hosting.ps1` generates the provider list from `GEMINI_API_KEY`,
  `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `CEREBRAS_API_KEY` (with `*_MODEL` overrides) and optional
  `MAP_AI_*`; `api/config.example.php`, `deploy.env.example`, `docs/MAPS.md`, `docs/API.md`,
  `docs/HOSTING.md` updated
- verified: local Go provider still works via providers list (`provider=opencode-go`), MCP
  create returns provider, and a dead first provider is skipped to the next configured provider
- Gemini live check: `gemini-2.5-flash-lite` now returns 404 ("no longer available to new users,
  use gemini-3.5-flash-lite"); switched the default to `gemini-3.5-flash-lite`, first attempt
  produced a valid map in ~5 s (`source=ai provider=gemini attempts=1`) on the local machine;
  defaults updated in config example, deploy.env, installer and docs
- host location check (co542363.tw1.ru): Gemini 400 "User location is not supported", OpenRouter
  403 security policy, Groq 403, Cerebras Cloudflare 403; Mistral (401) and SambaNova (200 models,
  including GLM-5.3) are reachable, GitHub Models returns plain "OK" and Pollinations limits
  anonymous replies to 1 per 45 s. Added `mistral` and `sambanova` providers to config example,
  deploy.env and installer; host config keeps Gemini first with `opencode-go` temporarily last
  until a host-reachable free key (Mistral/SambaNova) is added or the host moves to a supported
  region

## M16 — Cloudflare Worker proxy for Gemini

- `cloudflare-worker/` (wrangler.toml, src/index.js, README): Worker with `GET /health` and
  `POST /v1/chat/completions` (only `gemini-*` models, `max_tokens <= 4000`, `stream: false`,
  Bearer `PROXY_TOKEN` check, forwards to Gemini OpenAI-compatible endpoint with secret
  `GEMINI_API_KEY`, passes through status/body)
- `scripts/deploy-cloudflare-worker.ps1`: deploys with wrangler (`npx wrangler@4`), uploads secrets
  via `wrangler secret bulk`, verifies health + 401 guard + a real Gemini chat call, saves
  `worker-url.txt`/`worker-token.txt`, optionally prepends `gemini-proxy` to local and host configs
  (with config backup) and removes `opencode-go`
- verified locally: Worker logic unit-tested in Node (health, 401s, model allowlist, forwarded
  payload/headers, max_tokens clamp); deploy script `-DryRun` validates prerequisites
- deployed with the user's Cloudflare token: Worker at
  `https://battlecity-gemini-proxy.elysiumer.workers.dev`, secrets `GEMINI_API_KEY` and
  `PROXY_TOKEN` set; `/health` ok, unauthenticated POST 401, real Gemini reply "ok"
- `-UpdateHostConfig -RemoveGoProvider` run: temp-installer upload fixed to atomic `.new`+rename
  (direct STOR of new PHP files was rejected/403 by the host), local and host configs now start
  with `gemini-proxy` (url + token + gemini-3.5-flash-lite); host also keeps direct `gemini` and
  empty free-provider placeholders; `opencode-go` removed from both configs
- live host: 5 of 6 test maps returned `source=ai provider=gemini-proxy attempts=1..2` in 1.4-9.9 s
  (including MCP `create_survival_map`), one returned the procedural fallback after 2 invalid
  Gemini outputs; `/api/health` still ok; backup of the previous host config saved in `.local/`

## Current status

- M1: done. Web client with 3 stages, 3 enemy types, 5 power-ups, lives and touch controls.
  Pixel-art tanks and eagle, animated tracks, WebAudio sounds, particle effects, screen shake
  and the base breakdown sequence are merged (PR #4). Validation: level layout check, 16 logic
  checks (stage progression, eagle rules, lives/respawn, power-ups, shovel timer, enemy cap),
  8 random-play runs with no exceptions, sprite sheet and symmetry checks, empty browser console.
  Playtest on an Android device is done: the APK installs, runs and the touch controls work (M3).
- M2: done. Schema, API, migration runner, config, `.htaccess`, client sign-in and leaderboard,
  and smoke test are in place. Local DB is `ai_agent_local` with `bc_` table prefixes because the
  local MariaDB root account is unavailable. The host uses the existing `co542363_ely` database
  with the same `bc_` prefixes, because its MySQL accepts only local connections.
  Validation: PHP lint clean, 19/19 API smoke checks locally and on the host, browser sign-up +
  score save + board refresh with no console errors.
- M3: done. Capacitor project and APK workflow merged (PR #2). Release `v0.3.0` has
  `BattleCity-v0.3.0-debug.apk` built with `API_BASE_URL` pointing at the live host API
  (verified inside the APK's `assets/public/config.js`); `v0.2.0` remains as the offline build.
  Release signing not set up (debug signature only). Device playtest passed: installs and runs on
  Android, touch controls work. Haptics use the Vibration API: short buzz for an enemy kill,
  two pulses when the player loses a life, long rumble for the eagle; CI adds the `VIBRATE`
  permission to the generated manifest, and the effect can be toggled with the button or `V`.
  Release signing was added after `v0.4.0`: the workflow builds `assembleRelease` signed with the
  keystore kept in the repository secrets and verifies it with `apksigner`; `v0.5.0` is the first
  release-signed APK and all later builds share its key, so they install in place. Earlier debug
  APKs (`v0.1.0`-`v0.4.0`) used a fresh key each run and need a one-time uninstall. The keystore
  backup lives outside the repository at `D:\work\AILearning\Battlecity-release-key`.
- Local deploy: done. `scripts/deploy-local.ps1` serves `web/` and `/api/` at
  `http://localhost:8090/` (stop with `-Stop`).
- M4 (host deploy): done. Live at `https://co542363.tw1.ru/battlecity/` with the API at
  `/battlecity/api/`. All 17 deployed files matched their local SHA-256 after upload; schema
  applied and the one-time script removed; 19/19 host smoke checks pass; CORS preflight for
  `https://localhost` (Capacitor) returns the expected headers; browser sign-up and score save
  work; test rows were removed, so the leaderboard starts empty.
- M5: done. Start menu (`1 PLAYER`, `2 PLAYERS (AI CO-OP)`, `HELP`), help pages for all power-ups
  and enemy tank types, and the AI co-op partner are merged; release `v0.4.0` bundles them together
  with the haptics. Validation: canvas snapshots of the menu and both help pages, solo/co-op logic
  runs (respawn, stage carry-over, power-ups, game over), no console errors.
- Gameplay clip: `docs/media/battlecity-gameplay.mp4` (18.4 s, 768x720 H.264/AAC, 2.1 MB) shows the
  start menu, both Help pages and a co-op run with sound (recorded before the ally became blue).
- M6: done. Menu is the hub (sign-in + leaderboard), play screen is clean (EXIT + touch controls
  only), OPTIONS holds sound/vibration toggles, ally is blue, and web assets are cache-busted.
- M7: done. Level 2 corner spawns and all three level 3 spawn pockets were opened; every enemy
  spawn now reaches the whole playable field with 66-118 open tiles. `scripts/check-levels.mjs`
  guards this in CI; shipped in `v0.6.1`.
- M8: done. Ice inertia for player, AI ally and enemies (0.32 s glide, turn deferred while
  sliding); verified with a Node simulation (glide ~9.9 px, zero drift on normal ground, 411
  slide frames across player/ally/enemies on level 3, no NaN positions). Shipped in `v0.6.1`.
- M9: done. Opposing shells cancel on contact (swept boxes, spark + ping), same-team shells pass
  through; verified head-on, perpendicular, fast-bullet, ally-vs-enemy and same-team cases in
  Node. Shipped in `v0.6.1`.
- M10: done. Tank launcher icon (adaptive + legacy + round, all five densities) replaces the
  default Capacitor icon; `android-res/` is copied over the generated resources in CI. Shipped in
  `v0.6.2`.
- M11: done, extended in `v0.6.4`. Help gained a BACK row matching the Options style, tapping it
  no longer starts a game, and the game screen bar now has EXIT / PAUSE-RESUME / HELP; Help opened
  from a game pauses it and BACK resumes it (verified with a deterministic frame-pump harness).
- M12: done. `web/audio/stage-start.mp3` (from the root `1 - Track 1.mp3`) plays at the start of
  every stage, pauses with Pause/Help and stops in the menu; verified playback hook, mute skip and
  HTTP 200 (audio/mpeg). Shipped in `v0.6.5`; `v0.6.6` ships the same track with all metadata tags
  stripped (66 439 bytes, MPEG frames start at byte 0, no ID3v1/v2, 5.18 s duration kept).
- M13: done. One-command hosting installer (`scripts/install-hosting.ps1` / `.cmd`,
  `deploy.env.example`) and user/session migration (`scripts/migrate-users.ps1`,
  `migrate.env.example`) built on committed PHP templates in `scripts/hosting/` (all migrations
  bundled, auto-discovery of web/api files, private `.local/` backup, transactional id-mapped
  import), plus `docs/HOSTING.md` as the pipeline source of truth with the maintenance rule.
- M14: done. Campaign/Survival two-layer menu with AI co-op choices, 3-page Help, GLM-generated
  validated survival maps (`POST /api/maps/survival`), map MCP server (`api/mcp.php`), survival
  scoring (`mode` column + validation) and offline fallback; verified with PHP/Node tests, live
  GLM generation, MCP calls and a frame-pump menu/survival browser harness. Shipped in `v0.7.0`.
- M15: done. Multi-provider free map generation (Gemini -> OpenRouter GLM -> Groq -> Cerebras ->
  Mistral -> SambaNova -> optional custom) with failover and provider meta; direct Gemini works
  locally (gemini-3.5-flash-lite) but the current host region is rejected by Gemini/OpenRouter/
  Groq/Cerebras; current host serves Gemini through the Cloudflare Worker proxy, other free
  provider keys remain optional placeholders.
- M16: done. Cloudflare Worker Gemini proxy deployed at
  `https://battlecity-gemini-proxy.elysiumer.workers.dev` with `GEMINI_API_KEY`/`PROXY_TOKEN`
  secrets and verified end-to-end; `gemini-proxy` is the first provider in both local and host
  configs, `opencode-go` removed, and live host/MCP survival maps come from Gemini via the Worker
  (procedural fallback covers rare invalid outputs).
- M17: done. Co-op AI reworked with tile-aligned Dijkstra waypoints (`allyPathFind`) and two
  player-selectable stances: ATTACK rushes power-ups first and then the nearest enemy, firing in
  line and breaking bricks on the way; DEFENCE holds guard cells beside the eagle, hunts enemies
  approaching the base, and body-blocks shells aimed at the eagle/base wall at the cost of a
  life. Never fires through the eagle/base brick ring (`allyShotSafe`). Added ATTACK / DEFENCE
  buttons above the touch D-pad (`#ally-mode`), shown only in co-op gameplay, persisted in
  `localStorage` (`battlecity.allyMode`), plus `T` keyboard toggle; verified with Node simulations
  (attack kill, power-up capture, guard hold, enemy kill, shell block with one life lost) and
  browser checks (visibility, toggling, persistence, solo hiding, exit hiding, no console
  errors). Shipped in `v0.8.0`.
- M18: done. Three new power-ups (now 8 total, all listed on the Help bonuses page):
  LIFE adds +1 life to the tank that picks it up (player or AI ally), FROST turns all water
  tiles into slippery walkable ice, and MELT turns all ice tiles into water — every tank standing
  on melted ice (enemies, AI ally and player) drowns (enemies count as kills; the player/ally lose
  a life through the normal death/respawn path). New bonus glyphs/colors and WebAudio stings,
  updated Help layout for 8 rows. Verified in Node (extra life for player/ally, water->ice and
  tank traversal, ice->water drowning of enemy/ally/player, grounded tanks survive, pickup path)
  and in the browser (Help bonuses page layout and no console errors). Shipped in `v0.9.0`.
- M19: done. Remaining-enemy counter in the right HUD (2-column grid above the player lives
  icon) now draws small gray tank sprites (`tankSprite("basic", 0, 0)` at 10x10) instead of flat 5x5
  squares, keeping 20 slots aligned above the player/ally counters. Shipped in `v0.9.1`.
- M20: done. Distinct non-color silhouettes for enemy tanks: Basic keeps the classic hull;
  Fast has slim 2px tracks with a long thin 2px barrel and wedge front; Armor has heavy 4px
  tracks, wide blocky turret and short thick 4px barrel. Stage start pre-rolls the 20-enemy
  roster (same stage type mix), spawns from it, and the right HUD now draws each remaining
  enemy as its own type icon (grouped Basic, Fast, Armor) instead of identical gray icons;
  `remainingByType` decrements on kills (including grenades/frost-melt drownings). Shipped in
  `v0.9.2`.
- M21: done. Desktop web mode (non-coarse pointer) lost the co-op ATTACK/DEFENCE buttons
  because they lived inside `#touch`, which is hidden when touch controls are off. Added a
  dedicated `#ally-mode-web` button bar above the map shown only in co-op gameplay for non-coarse
  pointers; the original `#ally-mode` bar above the D-pad is shown only for coarse pointers. Both
  button sets share `data-ally-mode` state, `aria-pressed`, localStorage persistence and click
  handlers; `syncAllyModeUi` keeps them mutually exclusive and hides both in menu/solo/Help
  overlay. Shipped in `v0.9.3`.
- M22: done (API-only, no APK rebuild). Grafana Cloud monitoring via `GET /api/metrics`
  (Prometheus text format, Bearer `METRICS_TOKEN` / `metrics.token`): uptime+DB gauges, users,
  scores by mode/max/last 24h, active tokens, migrations, latest score/user timestamps, and
  survival-map AI telemetry from new `bc_map_runs` table (migration `003_metrics.sql`): runs by
  source/provider, attempts, latency sum, error count (recorded from `generate_survival_map` for
  both HTTP and MCP, failures swallowed so telemetry cannot break play). Endpoint returns 401
  without/wrong token, 404 when unconfigured, 200 text/plain otherwise; Grafana Cloud Metrics
  Endpoint integration scrapes it (authentication mandatory, public HTTPS, no redirects).
  `deploy.env.example`/`install-hosting.ps1`/`config.example.php`/`HOSTING.md` updated for
  `METRICS_TOKEN`. Verified locally and on the live host: 401/200, metrics parse, migration
  applied, map run counted. Grafana Cloud Metrics Endpoint scrape job confirmed live in Explore
  (`battlecity_up 1`).
- M23: done (docs-only, no deploy). Grafana dashboard `docs/grafana/battlecity-dashboard.json`
  (18 panels, `${DS_PROMETHEUS}` import input, no hardcoded job label) for API/DB status,
  users/sessions, scores by mode/24h/max, migrations, AI map runs by source/provider, fallback
  share, generation rate, 5m average latency, attempts/errors, score submissions 24h and time
  since last score/registration; import instructions and alert rule examples (API down, DB down,
  scrape missing, high fallback share, high latency) in `docs/grafana/README.md`; linked from
  README/HOSTING. JSON validated (18 panels, unique ids, all queries use `${DS_PROMETHEUS}`,
  grid within 24 columns).
- M24: done (API/backend only, no APK rebuild). Per-model-request monitoring for BattleCity:
  migration `004_model_monitoring.sql` (`bc_model_requests`, `bc_tool_calls`, `bc_monitor_alerts`,
  `bc_monitor_notifications`); `survival_call_ai` records every attempt with provider/model,
  attempt/retry flags, status/error type/message/HTTP status, duration_ms, prompt/completion/total/
  reasoning tokens and estimated USD cost (configurable pricing; `gemini-3.5-flash-lite`
  $0.10/$0.40 per 1M, monthly budget $60 as Go-plan-style hint); MCP `tools/call` records every
  tool name (create/validate/get prompt/unknown) with ok/error and duration. Bearer-protected
  `GET/POST /api/monitoring` actions: `summary` (totals, error/retry rates, tokens, cost,
  budget, by_provider/model, errors_by_type, tool_calls, top 10 expensive, top 10 slowest,
  recent errors), `status`, `report`, `check_alerts`, `notifications`, `test_email`, `pricing`.
  Immediate alerts are evaluated after each model request (error spike: >50% errors with >=2
  requests in 60m, cooldown 60m; monthly budget overrun, cooldown 24h) and logged/marked in
  `bc_monitor_alerts`; report/alert email transport supports Resend relay/SMTP/generic JSON/PHP
  mail with UTF-8 formatted report. Cloudflare Worker got `scheduled()` + cron `0 9 * * 1`
  (Monday 09:00 UTC) with `MONITOR_URL`/`MONITOR_TOKEN` secrets calling `action=report&period=week`.
  Agent access: TestProject `/ai/index.php` added local tool `get_battlecity_monitoring`
  (`battlecity_monitor` config) that calls the monitoring API over HTTPS with the Bearer token
  for period/from/to summaries; deployed live. Verified live: 401 no/wrong token, 200 summary,
  real API + MCP map calls produced 4 model requests (3 ok, 1 http error, 2 retries, 3959 tokens,
  cost $0.000521), 3 tool calls with counts/errors, dry-run alerts detected synthetic error spike
  (55.6% / 60m) and budget overrun ($70 > $60) and synthetic rows were removed, notification and
  report dry-run outputs valid UTF-8. Shared-host PHP `mail()`/sendmail proxy returned permission
  denied; the live host was then configured with `email.provider=relay` + `relay.type=resend`
  (`onboarding@resend.dev`) using `.local/resend.key`, and real Resend delivery was verified:
  `action=test_email` -> notification #3 `ok=true`, real weekly `action=report&period=week` ->
  notification #4 `ok=true` to `elysiumer@gmail.com`.
- M25: done (docs/media only). Recorded `docs/media/battlecity-monitoring.mp4` (58 s, 1280x720,
  20 fps, H.264 yuv420p, ~3.06 MB) — a deterministic animated tour built from live monitoring data
  covering per-request telemetry, slowest/expensive/error request ranking, MCP tool call counts,
  monitoring API + JSON response/auth/actions, AI-agent tool call and answer, immediate
  error-spike/budget alerts with dry-run verification, Resend email delivery log, weekly Worker
  cron and live URLs. Linked from MONITORING.md and README; no web/API deploy needed.
- M26: done (API-only deploy + docs/media). `/api/metrics` now exports AI model and MCP tool
  metrics from the monitoring tables: `battlecity_model_requests_total{provider,model,status}`,
  `battlecity_model_retries_total`, `battlecity_model_prompt_tokens_total`,
  `battlecity_model_completion_tokens_total`, `battlecity_model_cost_usd_total`,
  `battlecity_model_duration_ms_total`, `battlecity_model_errors_total{error_type}`,
  `battlecity_mcp_tool_calls_total{tool,status}` and
  `battlecity_mcp_tool_duration_ms_total{tool,status}`. Grafana dashboard JSON expanded from 18
  to 26 panels: AI Model Requests by Provider, AI Model Avg Latency, AI Model Cost, AI Model
  Tokens, MCP Tool Calls Total, MCP Tool Errors Total, MCP Tool Calls by Tool, MCP Tool Avg
  Latency. Verified live `/api/metrics` (7 model requests / $0.001006 / 7 697 tokens, 4 MCP tool
  calls / 1 error, tool durations). Video re-recorded at 62 s with a new Grafana Cloud
  "BattleCity Overview" dashboard scene (8 KPI tiles + 4 bar-chart panels for MCP and AI model
  metrics); docs/grafana README, HOSTING, MONITORING, README updated.
- M27: done (docs/media only). Extended the demo video to 70.5 s with an "Updated Grafana
  dashboard review" scene after the live dashboard: 18 base panels (API Up, DB Up, Users, Active
  Sessions, scores, max score, migrations, AI/fallback map runs, map latency/attempts,
  score/registration activity) + 8 NEW panels highlighted with live values and mini-bars (AI
  Model Requests by Provider, AI Model Avg Latency, AI Model Cost $0.001006, AI Model Tokens
  7 697, MCP Tool Calls Total 4, MCP Tool Errors Total 1, MCP Tool Calls by Tool 2/1/1, MCP Tool
  Avg Latency 4015/1/0 ms), header "+8 NEW PANELS", Grafana Cloud datasource chip and metric
  names footer. Re-recorded/encoded 1280x720 20 fps H.264 yuv420p ~4.03 MB; docs updated.
- M28: done. Co-op DEFENCE AI stops standing passively and being killed from range:
  * targets the enemy closest to the eagle/base across the whole field (lower rows/direct eagle
    column weighted) rather than ignoring enemies far from the base;
  * when stationary, turns the hull toward that target and fires only with a clear shot
    (`allyShotClear`, no wasting shells into walls); close threats are still chased directly;
  * for far targets chooses a firing-lane stance cell inside the perimeter (Manhattan distance
    <= 5 from the eagle, passable, aligned with the target column/row, reachable) so it moves
    around the base instead of standing on a single guard cell;
  * detects enemy shells headed for itself (`allyBulletHitsBox`/`allyIncomingThreat`) and sidesteps
    to an adjacent safe cell, holding it for 1.35 s (`ALLY_DODGE_HOLD`) until the shell passes;
  * body-blocks only shells whose path to the eagle is actually clear; shells stopped by an
    intact base-ring brick are no longer treated as suicide threats (`allyBulletThreatensBase`
    treats B/S as blockers). Shipped in `v0.9.4`.
- M29: done. 17×13 battlefield (+4 rows), adaptive canvas fit and Android virtual joystick
  (portrait only; no landscape-specific side controls):
  * `web/js/levels.js`: `ROWS = 17` (columns remain `GRID = 13`), eagle/player/ally spawns/base
    ring shifted down to rows 15-16, four new rows prepended to all three campaign levels;
    `parseLevel` checks 17 rows. `web/js/game.js`: `FIELD_W`/`FIELD_H` replace the square
    `FIELD`; pathfinding (Dijkstra), bounds, collision, bullet/ray tests, ally shot/dodge/threat
    checks, power-up spawn, freeze/melt loops and `BASE_RING_SET` all use `ROWS` × `GRID`.
    `web/js/render.js`: canvas grows to 256×304 (16px margins, 32px sidebar), HUD right column
    and `web/js/menu.js` 256×240 layouts vertically centered (`VY`), menu taps offset by `VY`.
  * Survival map schema migrated to 17×13 end-to-end: offline validator/generator/fallback in
    `web/js/mapgen.js` + `web/js/survival.js` (`ROWS`, base rows 15/16, 17-row fallback), API
    `api/src/Maps.php` (prompt, example, validator, repair, 300-attempt fallback, error
    messages, 17-row fixed fallback) and `api/mcp.php` tool descriptions/`minItems`/`maxItems`.
  * Adaptive fit in `web/js/main.js` (`fitScreen`): measures `visualViewport` width/height,
    caps width at `min(96vw, 768px)`, subtracts visible game bar, desktop ally-mode bar and touch
    controls in game (and the hints/account/leaderboard block in the menu), scales the 256×304
    canvas to fit both axes, sets `main` width to the canvas in game, and re-runs on
    resize/orientation/visualViewport changes, `syncChrome`, and a `ResizeObserver` on
    chrome/menu sections. CSS `#screen` is centered with `aspect-ratio: 256 / 304`; body uses
    `min-height: 100%` so short viewports can scroll instead of clipping.
  * Android touch movement replaced the 4-button D-pad with a circular `#joystick` +
    `#joystick-knob` (a11y label, pointer capture, 12%-width deadzone, ~34%-width clamped knob
    travel, dominant-axis 4-way quantization, `.active` styling). FIRE uses its own pointer
    capture so a second finger can fire while moving; joystick resets on blur, visibility
    change, menu/exit, Help overlay, start and pause. `ATTACK`/`DEFENCE` stay above the joystick;
    keyboard arrows/WASD, `T`, and desktop `#ally-mode-web` are unchanged. Touch controls hide
    on the menu/overlay and appear for coarse pointers only during play.
  * Validation: `node scripts/check-levels.mjs` passes all 3 levels (level 1 reach 217/217,
    level 2 196/196, level 3 192/192); PHP lint on `Maps.php`/`mcp.php` and a CLI test confirm
    the fallback map is valid 17×13 with fixed base rows 15/16 and extract/repair work; Node
    syntax checks and a 1,800-step co-op simulation pass with 17×13 grid invariants; Chrome
    headless CDP checks confirm desktop menu/game/overlay fit (1280×900, 760×480 game) and
    mobile (390×844, coarse touch) menu/solo/co-op fit with visible joystick/FIRE, upward
    joystick drag moves the player from y=256 to y=211 (x unchanged), knob transform clamps to
    `translate(0px, -40px)`, resets on release, and a simultaneous second touch fires a bullet;
    desktop/mobile screenshots reviewed. Docs updated (README, MAPS, API, PLAN).
- M30: done. Firepower (Star) reworked into four cumulative levels and weighted drops:
  * Star 1: player/ally shells speed up from 120 to 180 px/s; Star 2: up to two shells in
    flight while keeping the faster speed; Star 3: a single (max 1 active) red shell that
    destroys bushes `T` and bricks `B` it crosses, kills any enemy including 4-HP Armor in one
    hit, keeps flying through enemies and opposing shells (destroying the enemy shell), and is
    stopped only by concrete/steel `S` or the eagle; Star 4: same single red shell also passes
    through and destroys concrete/steel `S` tiles. `star` cap raised from 3 to 4; red shells are
    rendered red with a light core; Help text updated.
  * Bonus weighting: `POWER_WEIGHTS` gives Star weight 4 and every other bonus weight 1
    (`pickPowerupType()`, 36.4% Star vs 9.1% each other bonus) so firepower drops more often
    than any other bonus. `spawnPowerup()` uses the weighted pick.
  * Validation: Node mechanic tests pass for all star levels (speeds 120/180, max active
    1/1/2/1/1, red/breakSteel flags, star cap 4), Star 3 clearing bush/brick + one-shotting two
    4-HP Armor enemies + stopping at intact steel, Star 3 destroying enemy shells, Star 4
    destroying two steel tiles and killing an enemy beyond them, eagle safety, normal shell
    stop at steel, and a 1,100-sample weighted sweep (`star 400`, seven others `100` each).
    `node scripts/check-levels.mjs` and JS syntax checks pass. Help screenshot and red-shell
    render reviewed in headless Chrome; deployed to live host, verified by SHA-256 and release
    `v0.11.0` APK.
- M31: done. Scores moved into the menu with login search; unlogged game-end submit prompt:
  * Main menu is now CAMPAIGN / SURVIVAL / SCORES / HELP / OPTIONS (5 lines, `MAIN_Y=94`,
    `MAIN_STEP=20`); the `Top scores` list under the menu was removed. SCORES opens a canvas
    page showing `#rank`, login, score and `S<stage>`/`SV<stage>` (top 10); loading/empty/error
    and filtered states are drawn on the canvas. The HTML `#scores-panel` (search-by-login form
    with Search/Clear + screen-reader status) appears below the canvas only on the SCORES screen
    and is hidden in game/other menu pages; `scores.js` loads `GET /api/scores?limit=10` and
    `GET /api/scores?limit=10&username=<login>` (race-safe request sequence), and the menu's
    `setScores` drives the page. Canvas fit/ResizeObserver updated for the score panel.
  * API `GET /scores` now returns a global `rank` and supports optional `username` substring
    search (case-insensitive `LOCATE`, max 20 chars; rank assigned before filtering); response
    echoes `username` or null. Docs API/README/HOSTING and smoke test updated; smoke test grew
    from 19 to 22 checks (numeric rank, substring search, empty search).
  * Game end (state `gameover` or `victory`): signed-in players still auto-submit once per run;
    unlogged players get a modal prompt (`#end-modal`) with score/kills/stage summary and
    username/password fields plus **SIGN IN & SUBMIT**, **REGISTER & SUBMIT**, **NO THANKS**.
    Login/register errors stay in the modal; success saves the session, submits the current
    run once, shows `SCORE SUBMITTED` with the saved rank, and **CONTINUE** closes it. Skip/Escape
    suppresses the prompt for that run and marks it declined so a later sign-in does not submit
    the old run. `checkRun` prompts once per `game.runId`; main blocks game keys/canvas input
    while the prompt is open.
  * Validation: PHP lint + JS syntax checks pass; headless Chrome mock-API UI tests pass on
    desktop 1280x900 and mobile 390x844 (coarse): menu and SCORES page fit viewport, top scores,
    search "ali" -> 1 result, unknown -> no results, Clear -> 7 scores, Esc/Back restores fit;
    unlogged game over modal appears once per run, wrong password error stays in modal, Skip
    does not reopen, Register creates session and posts the run (`newbie*`, score 1234, stage 2,
    kills 9), success shows rank, Continue and menu session state update; mobile modal fits
    and login+submit posts tester score 700; zero runtime/console errors. Screenshots reviewed
    (menu, scores, search, modal, success). Deployed live, search smoke-tested on host, APK
    `v0.12.0` verified.
- M32: done (bugfix). Game no longer hangs after player death:
  * Root causes: (1) co-op human dies on last life while the AI ally is still alive:
    `state="dead"` `respawnPlayers()` only looked at `tryRespawn()` results, so the living
    ally counted as failure, the `lives<=0 && lives2<=0` gameover check was false, and the
    game looped in `state="dead"` forever with the ally never updated; (2) when a dead
    player's/ally's spawn tile was occupied by an enemy, `respawnPlayers()` retried every
    0.3 s while `state="dead"` froze the world, so the blocking enemy could never move and
    the game hung; (3) if the ally lost its last life while the human was already out,
    `tickAllyRespawn()` retried forever with both tanks dead.
  * Fix: `respawnPlayers()` now keeps playing if any tank is alive or any side still has
    lives; a blocked respawn sets a retry timer and returns to `state="play"` so the world
    keeps updating; new `tickPlayerRespawn()` mirrors ally respawn (0.3 s retry while
    playing, respawns with 2 s shield when spawn clears); `tickAllyRespawn()` stops when
    `lives2<=0`; `killPlayer()` ends the run after the 1.2 s pause when the ally's final
    death leaves the human already out; `update()` ticks player respawn during play.
    Normal solo 1.2 s death pause/respawn and final-death gameover are unchanged.
  * Validation: Node death/respawn suite passes 8 scenarios — solo normal pause+respawn
    (2 lives, shield), solo final -> gameover, co-op human last life with living ally
    continues (`state=play`, ally moves), co-op human out + ally respawns alone then ally
    final death -> gameover, ally out while human lives=0 alive keeps playing until human
    final death, spawn tile blocked by frozen enemy exits dead pause to `state=play` and
    respawns once cleared, both tanks sunk by Melt with 0 lives -> gameover, both respawn
    together with lives remaining. JS syntax + level checks pass; deployed live and
    verified hash/release `v0.12.1` APK.
- M33: done. Power-up lifetime doubled and overall drop rate doubled:
  * `POWERUP_TTL = 24` exported; `spawnPowerup()` now creates power-ups with `ttl: 24`
    (was 12 s, so they stay twice as long; last-3s blinking still applies).
  * `DROP_AT = {3, 6, 9, 12, 15, 18}`: every 3rd enemy carries a power-up, giving 6 drops
    per 20-enemy stage instead of 3 (kills 4, 11, 18), while the existing Star weighting
    (4:1 vs each other type) is unchanged.
  * Validation: Node test confirms spawned power-up TTL is 24 and exactly 6 of the 20 stage
    enemies (positions 3/6/9/12/15/18) have `drop=true`; existing firepower, death/respawn,
    level and syntax checks pass; deployed live, hash-verified, release `v0.13.0` APK.
- M34: done. Favicon / 404 fix:
  * Added `web/favicon.ico` generated from the tank launcher icon as a multi-size ICO
    (16x16, 32x32, 48x48 PNG-in-ICO, 1247 bytes) and `<link rel="icon" href="favicon.ico"
    type="image/x-icon">` in `web/index.html` so BattleCity pages request their own icon.
  * Uploaded the same `favicon.ico` to the domain web root `/public_html/favicon.ico` on the
    live host (and to `/public_html/battlecity/favicon.ico`) so
    `https://co542363.tw1.ru/favicon.ico` returns 200 instead of 404 for every page on the
    domain; no API or schema change. Version bumped to `0.13.1`; release APK verified.
- M35: done (live config + docs, no API/game code change). Investigated why Grafana showed
  `Fallback Map Runs = 5` with only Gemini called:
  * Live `api/config.php` had 7 provider entries but only `gemini-proxy` and direct `gemini`
    had keys; `openrouter-glm`, `groq`, `cerebras`, `mistral`, `sambanova` all had empty keys
    and were skipped by `survival_ai_providers()` before any HTTP call. `gemini-proxy` was
    the only successful provider (28 ok requests, 24 AI map runs); direct `gemini` failed 4/4
    with HTTP 400 "User location is not supported"; 5 maps fell back locally after Gemini
    invalid output + direct Gemini 400.
  * Backed up live config to `.local/host-config-backup-20261218-021457.php` and restored the
    `opencode-go`/`glm-5.3-flash` provider (from the earlier Go subscription key in the old
    host backup, `thinking: disabled`, attempts 2, timeout 60) as provider #2 between
    `gemini-proxy` and direct `gemini`; uploaded atomically over FTP and verified hash.
  * Verified from the live host via a temporary deleted probe: usable provider order is
    `gemini-proxy:gemini-3.5-flash-lite -> opencode-go:glm-5.3-flash -> gemini:gemini-3.5-flash-lite`;
    `opencode-go` returned a valid 17x13 map on attempt 1 (HTTP 200, 4.5 s) and monitoring now
    lists `opencode-go / glm-5.3-flash` (1 ok request, 1108 tokens); email relay config intact,
    API health ok. Docs updated with the live provider table and fallback explanation.
- M36: done (API-only, no APK rebuild). Host CPU, RAM and disk added to monitoring:
  * New `api/src/Host.php` collects host gauges defensively: CPU cores from `/proc/cpuinfo`,
    load averages from `/proc/loadavg` (fallback `sys_getloadavg()`), CPU usage percent from
    `/proc/stat` deltas between scrapes with a locked temp state file and load-per-core fallback
    on first/stale sample, RAM from `/proc/meminfo` (`MemTotal`/`MemAvailable`, used/available
    bytes/percent), disk from `disk_total_space()`/`disk_free_space()` on the document-root
    filesystem (total/used/free bytes/percent). Local/restricted hosts return partial/null safely.
  * `GET /api/metrics` exposes host gauges: `battlecity_host_cpu_cores`,
    `battlecity_host_cpu_usage_percent`, `battlecity_host_load1/5/15`,
    `battlecity_host_memory_total/used/available_bytes`, `battlecity_host_memory_used_percent`,
    `battlecity_host_disk_total/used/free_bytes`, `battlecity_host_disk_used_percent`.
  * `/api/monitoring` `summary` and `status` now include a `host` object with the same fields
    (so the AI agent's monitoring tool receives host CPU/RAM/disk automatically).
  * Grafana dashboard `docs/grafana/battlecity-dashboard.json` grows from 26 to 30 panels:
    Host CPU Usage, Host RAM Usage and Host Disk Usage gauges (0-100%, 70/90 thresholds) plus a
    Host CPU / RAM / Disk Usage (%) time series at y=56-69.
  * Validation: PHP lint + local fixture tests (`host_parse_proc_stat` total=1050 idle=890,
    loadavg parse, meminfo 75% used fixture, cores fixture=3, local disk metrics); live host
    `/api/metrics` verified to include all host gauges and `/api/monitoring?action=summary|status`
    to include `host` with plausible CPU/RAM/disk values; docs MONITORING/HOSTING/grafana README
    and README updated.
- M37: done (live map_ai config + docs). Expanded OpenCode Go failover using the AI agent key:
  * Confirmed the top-level `key` in `D:\work\AILearning\TestProject\config.local.php` (51-char
    OpenCode Go key) matches the restored `opencode-go` key; probed the other two OpenCode Go
    models from the AI agent engine list: `deepseek-v4.1-flash` and `mimo-v2.6-flash` both
    answered HTTP 200 with valid 17x13 maps on attempt 1 (thinking disabled, max_tokens 1400).
  * Backed up live config to `.local/host-config-backup-20261218-023419.php`; uploaded a config
    with ordered usable providers `gemini-proxy -> opencode-go (glm-5.3-flash) ->
    opencode-deepseek (deepseek-v4.1-flash) -> opencode-mimo (mimo-v2.6-flash) -> gemini
    (direct, still 400 location on this host)` before the five empty-key slots; duplicate
    provider was detected and corrected immediately, final config hash verified. AI agent key
    is used for all three OpenCode Go providers. Docs/MAPS updated with the live table.
- M38: done (Grafana dashboard/docs only). AI-model monitoring panels now show exact model names:
  * Panel #19 retitled "AI Model Requests by Provider / Model", expression
    `sum by (provider, model, status) (battlecity_model_requests_total)` with legend
    `{{provider}} / {{model}} · {{status}}`; panel #20 retitled "AI Model Avg Latency by
    Provider / Model (ms)" grouped by `(provider, model)` with legend `{{provider}} / {{model}}`.
  * Monitoring API `by_model` already returns provider + exact model; Prometheus metric already
    carries `model` label. Docs grafana README/MONITORING updated. Dashboard JSON revalidated.
- M39: done (live map_ai config + docs). Removed direct `gemini` from the live failover chain
  because it always returned HTTP 400 location-unsupported from this host and delayed fallback:
  * Fresh live config downloaded and backed up to `.local/host-config-backup-20261218-024724.php`;
    removed the `gemini` provider entry, uploaded atomically over FTP (5016 bytes, sha256
    `89de022ee5a540c5356c0c4d6e4addc447861c77c14a627aa6b2dda96b583e50`), and verified the
    downloaded config has no `gemini` entry and usable chain is `gemini-proxy ->
    opencode-go (glm-5.3-flash) -> opencode-deepseek (deepseek-v4.1-flash) ->
    opencode-mimo (mimo-v2.6-flash)` (4 usable providers; empty-key slots still skipped).
  * `/api/health` returns ok/db true after config update; docs/MAPS live provider table updated.
- M40: done. Live map-generation performance test + narrated MP4 video:
  * Test: 3 sequential 60 s stages against `POST https://co542363.tw1.ru/battlecity/api/maps/survival`
    (`{"difficulty":1}`, HTTPS keep-alive, no waiting between scheduled requests): 1 rps (60
    planned) -> 20×200, 38×429, 2 network resets, 200 latency avg 2.28 s / p50 1.43 / p95 4.24 /
    max 6.69; 2 rps (120) -> 20×200, 98×429, 2 resets, avg 2.81 / p50 1.31 / p95 5.91 / max
    9.60; 3 rps (180) -> 20×200, 155×429, 5 resets, avg 3.33 / p50 1.74 / p95 6.87 / max 11.47.
    All 60 admitted requests returned valid 17-row AI maps; 0 local fallbacks; no HTTP 5xx;
    429s averaged ~220-335 ms. Root limitation: `survival_map_throttle` per-IP 20 requests /
    sliding 60 s, so accepted throughput caps at 20 maps/min/IP regardless of 1/2/3 rps.
  * Failover under load: Gemini Proxy 37 maps (19 HTTP 429 quota errors during bursts, all
    absorbed), OpenCode Go GLM 21 maps, OpenCode DeepSeek 2 maps, OpenCode MiMo 0; monitoring
    day totals after test 126 requests / 104 ok / 22 errors / 129,998 tokens / $0.013258.
  * Video: `docs/media/battlecity-mapgen-loadtest.mp4` — 100.4 s, 1280x720, 20 fps H.264
    yuv420p + AAC mono narration (Microsoft Zira voice), 4,051,323 bytes, sha256
    `5080d32e9a176224c6e2fae9fd1954bb03dc8a95f316a3f093f771fcee617319`; seven animated scenes
    (title, setup, results table/latency bars, per-IP throttle rule, provider failover, limits &
    next steps, summary) with deterministic Chrome CDP frames + ffmpeg encode. Linked from
    README and docs/MONITORING.md; source frames/audio remain in temp (not committed).
- M41: done. Map editor and community map uploads (v0.14.0):
  * Backend: migration `005_custom_maps.sql` creates `bc_custom_maps` (id, nullable user_id FK,
    author, title, map_rows JSON, created_at); `api/src/CustomMaps.php` validates custom maps
    (17x13 allowed tiles, fixed eagle 16,6, five spawns empty, all five spawns can reach every
    non-S/W/E tile, eagle has reachable non-hard neighbor), cleans title/author, rate-limits
    uploads (20 / 10 min / IP) and provides list/get/create; `api/index.php` adds
    `GET /api/maps/custom` (`limit` or `id`) and `POST /api/maps/custom` (optional Bearer token
    attributes author to account username, guest author allowed). Export/import data scripts
    include bc_custom_maps with dedupe; installer cleanup removes `smoke_*` custom maps.
  * Game: `Game.start` supports `{custom:true, map}` as `playMode="custom"`; custom maps use
    the 17x13 grid, end in victory after clearing 20 enemies and are unranked (`checkRun` skips
    custom runs).
  * Editor UI: main menu gains **EDITOR** (6 items; CAMPAIGN/SURVIVAL/SCORES/EDITOR/HELP/OPTIONS,
    MAIN_Y=86/step=19); full-screen `#editor-modal` with 13x17 paint grid (empty/brick/steel/
    water/bush/ice), locked eagle/spawn markers (E/P/A/X), pointer paint/drag/right-click erase,
    palette, template/clear, title + guest author, upload status, solo/co-op test play,
    community list with LOAD/PLAY/REFRESH, responsive mobile layout. `editor.js` validates
    drafts locally (same rules) and API uploads; main wires editor overlay into menu sync and
    `startCustomMap`.
  * Validation: PHP lint + validation fixtures (empty valid, steel valid, wrong eagle/spawn/
    sealed/walled invalid, base ring valid); Node custom game stageclear -> victory; headless
    Chrome desktop 1280x900 editor test (6-item menu fit, 221 tiles, markers, palette,
    single/drag paint, wall validation rejection, erase, locked spawn, upload with title error
    then success, community refresh/Load/Play, custom game rows + no score prompt on victory,
    zero runtime errors) and mobile 390x844 fit (grid fully within viewport, scrollable overlay,
    community loaded); screenshots reviewed. Migration applied live, API/web deployed and
    verified (docs/API.md/README/HOSTING updated; smoke test 28 checks).
- M42: done. App version shown on the main menu screen:
  * Added `web/js/version.js` exporting `APP_VERSION = "0.14.1"` (single browser-side constant;
    kept in sync with `package.json` and the `?v=` cache query) and imported it in `menu.js`.
  * Main menu canvas draws `APP v0.14.1` bottom-right (right-aligned at x=240, y=230, 8px
    monospace `#5c7a91`) beneath the select/start hints; other menu screens unchanged.
  * Validation: menu render screenshot checked, version constant/query/package consistency
    confirmed, mobile/desktop menu fit unchanged; deployed live and APK `v0.14.1` verified.
- M43: done. Star gun upgrades persist to the next map until the tank dies:
  * `startStage(index, rowsOverride, carryOver)` captures each existing tank's `star` before
    rebuilding players and passes it to `makePlayer(type, spawn, star)` (clamped 0..4); campaign
    stage transitions call `startStage(stage+1, null, true)` and survival transitions call
    `startStage(stage+1, rows, true)` for both immediate and delayed map arrival. `reset()` /
    new run still starts at Star 0, and `killPlayer`/`tryRespawn` already reset only the dead
    tank's Star to 0; co-op partners keep independent levels.
  * Validation: Node suite passed 5 scenarios — campaign 2->next stage, 4->stage 3/victory;
    death clears immediately, respawn 0 and next stage stays 0; co-op player 1 / ally 4 carry
    separately, ally death clears only ally and next stage carries 1/0; survival immediate and
    delayed-next-map carry 3; new run resets 0 and makePlayer clamps 0..4. Existing firepower,
    death/respawn, custom game/editor tests pass; JS syntax/level checks pass. Version 0.14.2;
    deployed live and release APK verified.
- M44: done. Water counts as a passable tile in all map validation/connectivity (Frost bonus
  turns water into walkable ice):
  * API survival prompt (`api/src/Maps.php`): W described as passable for reachability because
    Frost freezes it; hard reachability now blocks only S/E and requires every non-S/E tile
    reachable from each spawn; open-area rule blocks B/S/E and allows `. T I W`; prompt
    checklist and clarity text updated. `validate_survival_map`: hard flood blocked `S,E`,
    open flood blocked `B,S,E`, nonHard counts non-S/E, spawn hard check only S/E.
  * Offline `web/js/mapgen.js` (`HARD={S,E}`, `openBlocked={B,S,E}`), map editor client
    `web/js/editor.js` and server `api/src/CustomMaps.php` validation/connectivity/eagle-adjacent
    checks (only steel/eagle block; water neighbor counts), campaign level checker
    `scripts/check-levels.mjs` (`HARD={S,E}`, `OPEN_BLOCKED={B,S,E}`), docs MAPS/API/README.
  * Validation: handcrafted brick/steel-valid map with a 4-water ring pocket is valid in both
    PHP survival/custom validators and JS mapgen (old rules rejected it); replacing the ring
    with steel is rejected with walled-off errors in all validators; offline fallback valid;
    prompt text assertions pass; level checks pass (open/reach counts updated: L1 159/220,
    L2 139/208, L3 110/202); JS/PHP lint pass. Version 0.14.3; live API/web deployed, water-ring
    upload accepted via live API then cleaned; APK v0.14.3 verified.
- M45: done. Fixed stale JS modules causing old water-validation errors in editor:
  * Live host returns `Cache-Control: max-age=31536000` for JS/CSS despite `.htaccess`
    (confirmed headers), while index.html is no-cache. Only `main.js`/`style.css` URLs carried
    `?v=`, so nested ES-module imports (`./editor.js`, `./game.js`, ...) stayed cached for a
    year and old clients rejected water-passable maps (screenshot: 59/140 reachable from
    old validator omitting water from nonHard).
  * Added `?v=0.14.4` to every internal relative import across `web/js/*.js` so each release
    gets fresh module URLs; main.js query bumped; editor header shows `APP v<version>` via
    version.js (`#editor-kicker`). Added `scripts/check-version.mjs` validating package.json,
    version.js, index asset queries and every relative import query; Android workflow runs it
    with `check-levels.mjs`.
  * Docs HOSTING/README/PLAN updated with host cache behavior and bump checklist. Validation:
    live headers confirmed cache issue; headless live test with fresh context shows new
    `editor.js?v=0.14.4`, water-heavy map (full-width water barrier + bush rows + steel patches
    + base) validates/uploads/plays; check-version/check-levels/syntax pass; deployed and APK
    v0.14.4 verified.
- M46: done. Per-map bonus drop chances and own-map delete in editor (v0.15.0):
  * Migration `006_custom_map_bonus_rates.sql` adds nullable `bonus_rates JSON` to
    `bc_custom_maps`; `CustomMaps.php` normalizes legacy/null rows to defaults and validates
    upload `bonusRates` (all 8 bonus keys, integer 0-100, total <=100; 422 otherwise).
  * API: `GET /maps/custom` list/get include `bonusRates` and `mine` for the optional Bearer
    viewer; `POST /maps/custom` persists `bonusRates`; new `DELETE /maps/custom` requires a
    signed-in owner and deletes only own maps (401 without token, 404 for guests/others/missing).
  * Editor: bonus drop chances panel with 8 inputs, live total/remainder display, client-side
    validation and reset defaults; upload includes `bonusRates`; community LOAD restores rates and
    PLAY passes them to the game. Community items show DELETE (with confirm) only when
    `map.mine` is true. Export/import data scripts include `bonus_rates`; smoke test expanded to
    36 checks covering invalid rates, persisted rates, mine flags and owner-only deletion.
  * Gameplay: `Game.start` accepts custom `bonusRates`; custom maps roll a bonus per enemy kill
    using their percentages (remainder = no drop) and `spawnPowerup(forcedType)`; campaign and
    survival keep `DROP_AT`/`POWER_WEIGHTS` every-third-enemy drops unchanged.
  * Docs API/README/HOSTING/PLAN updated; version bumped to 0.15.0 with `check-version` passing.
    Validation: PHP lint and bonus-rate fixture tests, Node Game drop/rollout tests, PHP/JS
    syntax, smoke/live checks; deployed with migration 006 and APK verified.
- M47: done. Bonus spawn places, bonus lifetime and per-map enemy counts in editor (v0.16.0):
  * Editor: new **★ BONUS SPAWN** brush toggles optional bonus spawn markers on empty/ice tiles
    (markers removed automatically when painted over with incompatible tiles; right-click removes
    a marker first); markers saved with the map as `bonusSpawns`, spawned in rotation when custom
    bonuses drop, with random free-tile fallback when none are marked/available. Bonus panel adds
    **bonus lifetime** (1-600 s, default 24) and spawn-tile count/clear; new **ENEMIES** panel adds
    basic/fast/armor counts (0-100 each, total 1-100, default 14/4/2).
  * Gameplay: `Game.start` accepts `bonusSpawns`/`bonusLifetime`/`enemyCounts`; custom maps spawn
    bonuses at marked places with their configured lifetime, use exact shuffled enemy counts and
    end in victory after that total; campaign and survival keep 20-enemy stages, 24 s lifetime and
    random bonus placement. HUD shows custom enemy total and caps icon rows at 20 with `+N`.
  * API/DB: migrations `007_custom_map_bonus_spawns_lifetime.sql` (`bonus_spawns JSON`,
    `bonus_lifetime SMALLINT`) and `008_custom_map_enemy_counts.sql` (`enemy_counts JSON`);
    `CustomMaps.php` normalizes legacy rows to defaults and strictly validates uploads (422);
    export/import data scripts include new columns; smoke test expanded to 41 checks; API/README/
    HOSTING/PLAN docs updated; version bumped to 0.16.0 with `check-version` passing.
  * Validation: PHP lint and bonus/spawn/lifetime/enemy fixture tests, Node Game settings/drop/
    spawn/roster/lifetime/victory tests, JS syntax, PowerShell parse, mock editor CDP tests
    (marker brush/toggle/right-click/clear, lifetime/enemy validation, upload/load/play settings,
    signed-in delete, mobile layout); live checks after migration/deploy and APK verified.
- M48: done. Fixed MELT making enemies stuck and the ally stop attacking (v0.16.1):
  * MELT now destroys any tank whose body overlaps a melted ice tile (not only when its
    center cell is ice), so tanks straddling an ice edge cannot be left frozen overlapping
    the new water tile.
  * Drops stale ally navigation after grid changes (melt/frost/shovel/brick hits) and makes
    the ally skip unreachable power-ups/enemies, pick reachable enemies first, or move to a
    reachable firing stance aligned with an unreachable enemy; stationary ally aims at a
    target in both ATTACK and DEFENCE modes. Defend mode no longer paths into unreachable
    enemy cells.
  * Docs/version bump to 0.16.1 with `check-version`; regression tests cover straddling
    melt deaths, navigation resets, reachable goal choice, firing across water and defend
    fallback. Deployed and APK verified.
- M49: done. AI map generator for the map editor (v0.17.0):
  * Editor: new **AI MAP GENERATOR** chat panel (prompt input, Enter-to-send, chat log bubbles,
    loading/error/success status). A 1-500 character description is sent to
    `POST /api/maps/custom/generate`; the validated generated map + suggested title load into
    the grid, bonus/enemy settings reset to defaults, and bonus spawn markers clear. Users edit
    the map normally and only upload if they choose; generation never saves/uploads.
  * Backend: `api/src/EditorMaps.php` adds editor-specific prompt/spec/long-term rules, JSON
    extraction with fenced/array tolerance, repair of eagle/spawns/sealed-eagle, strict
    `custom_map_validate()` checks, validator-feedback retries, shared `map_ai` provider
    failover and a validated local fallback; generation is rate-limited per IP (20/10 min).
    API endpoint `POST /maps/custom/generate` returns `{ok, title, rows, meta}`.
  * MCP: `api/mcp.php` (1.1.0) adds `create_editor_map`, `validate_editor_map` and
    `get_editor_map_prompt` (with long-term rules), documented in docs/MAPS.md/API.md.
  * Validation/docs: PHP editor-map fixture tests (spec example valid, extraction, repair,
    fallback, description limits), smoke test expanded to 43 checks (generation description
    validation), docs API/MAPS/HOSTING/README/PLAN updated, version 0.17.0 with
    `check-version`; mock editor CDP tests cover generation/loading/editing/upload and errors,
    live deployment + MCP + browser verification and APK.
- M50: done. AI editor generation now also generates enemy counts and bonus settings (v0.18.0):
  * `editor_map_spec()`/`editor_map_user_prompt()`/long-term rules now require returning
    `enemyCounts` (basic/fast/armor 0-100, total 1-100), `bonusRates` (all 8 keys 0-100,
    total <=100), `bonusLifetime` (1-600) and optional `bonusSpawns` alongside title/rows.
  * `editor_map_extract()` preserves the settings fields; generation validates them with the
    same `custom_map_parse_*` validators as uploads and retries with feedback on invalid layout
    or settings. `editor_map_settings_from_description()` derives valid fallback settings from
    description keywords (enemy count/type, bonus frequency/specific bonuses, lifetime wording)
    and fills omitted settings; fallback returns validated settings too.
  * API `POST /maps/custom/generate` and MCP `create_editor_map`/`get_editor_map_prompt` return
    and document the settings; the editor applies generated enemy counts, bonus rates, lifetime
    and bonus spawn markers after loading the rows and summarizes them in the chat log.
  * Docs MAPS/API/HOSTING/README/PLAN updated; PHP fixtures + mock browser tests updated;
    version bumped to 0.18.0; live API/MCP/browser verification and APK after deploy.
- M51: done. Reorganized map editor layout (v0.18.1):
  * Community Maps panel moved to its own column directly right of AI Map Generator
    (`editor-col-community`); Upload Your Map remains under AI Generator in the middle column.
  * Enemies and Bonus Drop Chances panels moved below the map board in the map column
    (`editor-col-map`), stacked full-board width.
  * Editor shell widened to 1320px on desktop with a 3-column grid (`444px` board column +
    two flexible side columns), 26px cells/3-column compact grid at 981-1180px, and single
    column below 980px using CSS `display: contents` + order to keep mobile order map, AI,
    upload, community, enemies, bonus. Version 0.18.1, layout CDP tests and APK verified.
- M52: done. Web install link, Armata tank and reworked bonus icons (v0.19.0):
  * Web menu: added `#install-app` link under the hints pointing at the current release APK
    (`BattleCity-v0.19.0.apk`), hidden in-game and inside native Capacitor; `check-version.mjs`
    now also verifies the install link matches the package version; README/HOSTING updated.
  * Armata enemy: big red sprite (drawn 20px over the 16px tile), 3 HP, slower speed, 400 pts;
    rare in campaign/survival (5/6/7% per stage) and selectable in editor/AI/API `enemyCounts`
    (`armata` optional on upload for compatibility, default 0, always returned). Every 3-5 s it
    breaks down (stops, no shooting, rising gray smoke in renderer) for ~1.6-2.5 s, then resumes;
    while running it sometimes (32% per shot) turns and fires a friendly-fire orange shell at
    another enemy tank, which can damage/kill that ally. Added to HUD icons, Help enemy page and
    editor ENEMIES panel (4 inputs), API validation/docs, AI prompt/long-term rules/heuristics.
  * Bonus icons: new `web/js/icons.js` `drawPowerupBadge()` shared by battlefield and Help:
    bullet for Star/firepower, red heart for Life, teal helmet, clock face, green grenade,
    shovel, blue snowflake for Frost and orange flame for Melt; old letter tiles removed.
  * Validation: PHP/api-smoke fixtures updated for armata; Node gameplay tests added for Armata
    stats/breakdown/smoke-stop/ally-shooting/friendly-fire/HUD counts and icons rendering; CDP
    tests for editor Armata input, AI generated counts, icon screenshots and install link;
    deployed API/web, live verified and APK v0.19.0 checked.
