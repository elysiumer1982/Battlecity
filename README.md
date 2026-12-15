# BattleCity

A tank-defence game in the spirit of the 1990 8-bit classic: protect the Eagle base, clear every enemy in each stage, collect power-ups.

Live: <https://co542363.tw1.ru/battlecity/> (`/battlecity/api/` for the JSON API).

## Download

The APK is **not** a repository file: it is attached to a GitHub Release, so it does not appear in the
repository's file list. Get it here:

- Latest release page: <https://github.com/elysiumer1982/Battlecity/releases/latest>
- Direct APK (`v0.6.6`, release-signed, connected to the live API): <https://github.com/elysiumer1982/Battlecity/releases/latest/download/BattleCity-v0.6.6.apk>

On the release page, scroll to **Assets** (the APK is listed there). From `v0.5.0` on the APK is
signed with a stable release key, so newer versions install straight over older ones. Builds up to
`v0.4.0` were debug-signed with a fresh key per CI run, so **uninstall the old app once** before
installing `v0.5.0` or newer; after that updates keep your setup.

- **Web**: plain JavaScript (ES modules) + Canvas 2D, no build step. Served as static files.
- **Backend**: PHP 8.2 + MySQL 8.4 JSON API (accounts, scores, saves).
- **Android**: Capacitor WebView shell around the same web client, APK built in GitHub Actions and attached to GitHub Releases.
- **Scope v1**: 3 stages, start menu with 1 player, 2 players (AI co-op) and Help, scores.

## Modes and controls

- **1 PLAYER**: the classic solo run; 3 lives.
- **2 PLAYERS (AI CO-OP)**: a second, blue tank driven by the AI fights alongside you, chases and
  shoots the nearest enemy, guards the eagle when the field is clear and respawns on its own
  (both tanks have 3 lives, shown in the HUD; the score is shared).
- **HELP**: describes every power-up (Star, Helmet, Clock, Grenade, Shovel) and every enemy tank
  type (Basic, Fast, Armor) with icons and stats.
- **OPTIONS**: sound on/off and vibration on/off (the vibration row shows `N/A` when the browser
  has no Vibration API). Both choices persist in `localStorage`.

Audio: each stage opens with the bundled `web/audio/stage-start.mp3` jingle (plays once per
stage, respects the sound on/off setting and pauses with Pause/Help/EXIT); shots, engines, impacts,
explosions and pickups are synthesized with WebAudio.

Gameplay rules: brick walls break, steel needs the Star upgrade, water stops tanks, bushes hide
tanks. On **ice** every tank — the player, the AI ally and the enemies — keeps gliding in its
travel direction for a moment after the input stops or turns away, so stopping and turning take a
beat longer on ice tiles. Shells from opposing sides cancel each other out when they meet in
flight (player/ally shells vs enemy shells); same-side shells pass through each other.

Menu: `Up/Down` select, `Enter/Space` confirm, tap or click an item; in Help `Left/Right` flips
pages, `Enter/Esc` or the on-screen **BACK** row (same yellow label + tank cursor as Options)
returns to the previous screen; in Options `Enter` toggles the row. The menu is the hub: the
sign-in form and the leaderboard are shown there. In a game they are hidden, the on-screen D-pad
and FIRE appear on touch devices, and three buttons sit right above the map: **EXIT** (back to the
menu), **PAUSE/RESUME** (same as `P`) and **HELP** (opens the Help pages as an overlay with the
game frozen; BACK returns to the same game and resumes it). In game: arrows / WASD move,
`Space` fire, `P` pause, `M` mute, `V` vibration, `Enter` restart (returns to the menu).

Planning docs: [`docs/STACK_ANALYSIS.md`](docs/STACK_ANALYSIS.md), [`docs/PLAN.md`](docs/PLAN.md), [`docs/API.md`](docs/API.md).

Gameplay clip (18 s, with sound — menu, help pages and AI co-op):
[`docs/media/battlecity-gameplay.mp4`](docs/media/battlecity-gameplay.mp4).

## Run locally

Requirements: PHP 8.2+ with `pdo_mysql`, MySQL/MariaDB, and the local server script.

1. Create the database and a user that can read/write it.
2. Copy `api/config.example.php` to `api/config.php` and fill in the DB credentials and CORS origins.
3. Apply the schema:

   ```
   php api/migrate.php
   ```

4. Start the web client and API on `http://localhost:8090/`:

   ```
   powershell -ExecutionPolicy Bypass -File scripts\deploy-local.ps1
   powershell -ExecutionPolicy Bypass -File scripts\deploy-local.ps1 -Stop
   ```

5. Run the API smoke test (19 checks: auth, tokens, score validation, leaderboard, logout):

   ```
   powershell -ExecutionPolicy Bypass -File scripts\api-smoke.ps1
   ```

The game saves a signed-in player's result automatically when a run ends, and shows the top 10 on the page.

## Deploy to a new hosting (one command)

Requirements on the new host: PHP 8.2+ (`pdo_mysql`, `curl`), MySQL/MariaDB with an existing
database and user, Apache with `.htaccess`/`mod_rewrite` (or Nginx equivalents) and HTTPS.

1. Create the database and user on the host (the tables are created by the installer).
2. Copy `deploy.env.example` to `deploy.env` (git-ignored) and fill in `FTP_*`, `PUBLIC_URL`,
   `DB_*` and optional `CORS_ORIGINS` / `GITHUB_TOKEN`.
3. Run one of:
   - `powershell -ExecutionPolicy Bypass -File scripts\install-hosting.ps1`
   - double-click `scripts\install-hosting.cmd`
   - add `-DryRun` to validate the config and print the upload plan without touching the host.

The pipeline then, in order: uploads `web/*` and `api/*` over FTP atomically (`.new` → rename),
generates `api/config.php` on the server from the env values, applies every `db/migrations/*.sql`
through a temporary token-protected one-shot script (removed afterwards even on failure), verifies
the SHA-256 of every public file, checks `/api/health`, runs the 19-check API smoke test and
deletes the smoke-test users so the leaderboard starts empty.

Existing users, scores and active sessions are moved with a second command
(`scripts\migrate-users.ps1`, configured by `migrate.env` from `migrate.env.example`; supports
`-DryRun` and `-SkipTokens`). It exports from the old host via a temporary token-protected script,
keeps a private backup in `.local\migration-backup-<timestamp>.json`, imports on the new host in a
transaction and deletes both temporary scripts afterwards. Re-running is safe.

Optional post-install hooks (need `GITHUB_TOKEN` in `deploy.env`):
- `-UpdateApiBaseUrl` sets the repository variable `API_BASE_URL` to the new
  `<PUBLIC_URL>/api/`;
- `-ReleaseTag v0.7.0` also creates that git tag on the current `main` commit, so GitHub Actions
  publishes a release-signed APK that points at the new API (push `main` first).

The full pipeline description, verification checklist and the maintenance rule for future
features live in [`docs/HOSTING.md`](docs/HOSTING.md).

## API

`GET /api/health`, `POST /api/register`, `POST /api/login`, `POST /api/logout`, `GET /api/me`, `POST /api/scores`, `GET /api/scores`.

Full request/response reference and validation rules: [`docs/API.md`](docs/API.md).

## Android APK

GitHub Actions builds a debug APK on every push to `main` and on tags `v*`; a tag also creates a
GitHub Release with the APK attached. The game is bundled in the APK and works offline.

To connect the APK to a deployed API, set the repository variable `API_BASE_URL` (Settings →
Secrets and variables → Actions → Variables) to the absolute API base, for example
`https://<host>/battlecity/api/`. The workflow writes it into `web/config.js` before packaging.
Leave the variable unset to keep the default relative base (offline play; scores disabled).

Releases `v0.3.0` and `v0.4.0` were built with `API_BASE_URL` set to the live API; `v0.2.0` is the
offline build.

Release signing: when the repository secrets `ANDROID_KEYSTORE_BASE64`,
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` are present, the
workflow builds `assembleRelease`, signs it with that keystore, verifies the signature with
`apksigner` and attaches `BattleCity-<tag>.apk`. Without the secrets it falls back to a debug APK.
`v0.5.0` is the first release-signed build and uses the same key for every later release.

## Haptics

On Android the APK vibrates with the action: a short 22 ms tap when an enemy tank is destroyed, a
two-pulse pattern when the player loses a life, and a longer rumble when the eagle falls. The CI
workflow adds `android.permission.VIBRATE` to the generated manifest, because WebView ignores the
Vibration API without it.

Toggle the feedback in **OPTIONS → VIBRATION** in the start menu or with the `V` key; the choice is
stored in `localStorage`. Browsers without the Vibration API show `N/A` there and ignore it.

## Layout

```
web/        static game client (deployed to public_html/battlecity/)
api/        PHP API (deployed to public_html/battlecity/api/)
db/         SQL migrations
android/    Capacitor project (added in milestone M3)
docs/       analysis, plan and API reference
scripts/    local server, API smoke test, dev router
.github/    CI: APK build and release
```

## Secrets

`ftp.env`, `config.php` and keystores are git-ignored. Never commit them.
