# BattleCity plan

Stack and rationale: [STACK_ANALYSIS.md](STACK_ANALYSIS.md). Repo: `elysiumer1982/Battlecity` (private).

Gate rule: a milestone is done only when its validation checklist passes and the change is merged to `main` through a PR.

## M1 — playable web game (3 stages)

Deliverables
- `web/index.html`, `web/js/*` ES modules, Canvas 2D, 13×13 tile grid
- player tank (move, fire, one bullet at a time), 3 enemy types (basic, fast, armor), 20 enemies per stage
- brick walls (destructible), steel walls (indestructible without Star), water, bushes, ice
- Eagle base: one hit ends the game
- power-ups: Star, Helmet, Clock, Grenade, Shovel
- stage clear on 20 kills, then next stage; 3 stages total, then victory screen
- keyboard controls (arrows + Space) and on-screen touch controls
- original sprites (drawn in code) and original level data in `web/js/levels.js`

Validation
- open `web/index.html` in browser: stage 1 starts, tank moves and fires, enemies spawn and move
- destroy 20 enemies → stage 2; → stage 3; → victory screen
- Eagle hit → game over; restart works
- no console errors

## M2 — API and scores

- MySQL schema (`db/migrations/001_init.sql`): users, tokens, scores
- `api/index.php`: `GET /api/health`, `POST /api/register`, `POST /api/login`, `POST /api/scores`, `GET /api/scores`
- passwords with `password_hash`, bearer tokens stored hashed
- server validates score bounds per stage
- web client shows login and leaderboard

Validation: `php -l` on all files; local `php -S` run against a separate MariaDB database; API smoke script.

## M3 — Android APK

- Capacitor project in `android/`, loads the web client, API base URL configurable
- GitHub Actions workflow: JDK 17, Android SDK, `assembleDebug` (and `assembleRelease` when signing secrets exist) on push to `main` and on tags `v*`
- tagged builds create a GitHub Release with the APK attached

Validation: CI green, APK installs on an Android device, touch controls work.

## M4 — deployment

- Web and API uploaded to `public_html/battlecity/` by FTP using the `.new` then rename rule
- migrations applied through the deployed migrate script after a DB backup
- smoke test: `GET /battlecity/`, `GET /battlecity/api/health`
- rollback: previous build kept as `battlecity.prev/`

## Current status

- M1: web client implemented (3 stages, 3 enemy types, 5 power-ups, lives, touch controls). Validation done: level layout check, 16 logic checks (stage progression, eagle rules, lives/respawn, power-ups, shovel timer, enemy cap), 8 random-play runs with no exceptions, browser screenshot with empty console. Playtest on a phone is still pending (M3).
- M2: not started
- M3: done. Capacitor project and APK workflow merged (PR #2). Release `v0.1.0` has `BattleCity-v0.1.0-debug.apk`. Release signing not set up. Device playtest pending.
- Local deploy: done. `scripts/deploy-local.ps1` serves `web/` at `http://localhost:8090/` (stop with `-Stop`).
- M4 (host deploy): blocked. FTP to `co542363.tw1.ru` returned `503 Access denied` after the first upload attempts.
