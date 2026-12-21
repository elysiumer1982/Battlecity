# BattleCity hosting pipeline

This document is the source of truth for installing and moving BattleCity: the web client, the PHP
API, the MySQL schema, the existing users/scores, and the Android release that points at the API.
Keep it up to date together with the scripts whenever a feature changes what gets deployed.

## What is deployed

| Part | Source in repo | Destination on a host |
| --- | --- | --- |
| Web client | `web/` (`index.html`, `config.js`, `.htaccess`, `css/`, `js/`, `audio/`) | `PUBLIC_URL` root (e.g. `public_html/battlecity/`) |
| API | `api/index.php`, `api/.htaccess`, `api/src/` | `PUBLIC_URL/api/` |
| API config | generated from `deploy.env` (never committed) | `PUBLIC_URL/api/config.php` |
| Schema | all `db/migrations/*.sql` in name order | tables in the configured MySQL database |
| Android APK | `.github/workflows/android.yml`, `android-res/` | GitHub Releases (tag `v*`) |

The API URL for the APK is the GitHub repository variable `API_BASE_URL`
(workflow writes it into `web/config.js` before packaging). The web client uses a relative
`api/` base when that file is empty, so it works under any host path without changes.

## Quick start (new hosting)

Prerequisites on the new host:

- PHP 8.2+ with `pdo_mysql` and `curl`;
- MySQL/MariaDB with an existing database and user;
- Apache with `.htaccess`/`mod_rewrite` (or Nginx equivalents: front controller for `/api/`,
  deny access to `api/src/`, `api/config.php`, `api/migrate.php`, `.htaccess` no-cache headers);
- HTTPS certificate;
- FTP account with write access to the deploy directory.

Steps:

1. Create the database and user on the host.
2. `copy deploy.env.example deploy.env` and fill in `FTP_*`, `PUBLIC_URL`, `DB_*`,
   optionally `CORS_ORIGINS` and `GITHUB_TOKEN` (`deploy.env` is git-ignored via `*.env`).
3. Run one command:
   - `powershell -ExecutionPolicy Bypass -File scripts\install-hosting.ps1`
   - or double-click `scripts\install-hosting.cmd`
   - add `-DryRun` to validate config and print the upload plan without network calls.
4. Optional: move existing users/scores (see below).
5. Optional: point the APK at the new API:
   - `-UpdateApiBaseUrl` (or set the variable manually in GitHub settings) for
     `API_BASE_URL = <PUBLIC_URL>/api/`;
   - `-ReleaseTag v0.7.0` creates the tag on the current `main` commit; push `main` first.

## Install pipeline (`scripts/install-hosting.ps1`)

Environment (`deploy.env`, see `deploy.env.example`):
`FTP_HOST`, `FTP_PORT`, `FTP_USER`, `FTP_PASSWORD`, `FTP_REMOTE_DIR`, `FTP_PASSIVE`, `FTP_TLS`,
`PUBLIC_URL`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`, optional `CORS_ORIGINS`,
optional `GITHUB_TOKEN`.

Steps performed:

1. Discovers all files under `web/` and under `api/` (every API file except `config.php`,
   `config.example.php`, `migrate.php`).
2. Creates `api/`, `api/src/`, `css/`, `js/`, `audio/` directories over FTP.
3. Uploads every file atomically: writes `<path>.new`, deletes the old `<path>`, renames `.new`
   to `<path>` (rename uses the absolute FTP path).
4. Generates `api/config.php` on the server from `deploy.env` (`db`, `token_days` = 30,
   `cors_origins` = site origin + `https://localhost` + `capacitor://localhost` +
   `http://localhost:8090` + `CORS_ORIGINS`).
5. Uploads `scripts/hosting/install-schema.php` as `api/_install_<id>.php` with two placeholders
   replaced: a random token and a base64 JSON bundle of every `db/migrations/*.sql`. Calls
   `?t=<token>&action=install`: creates `bc_migrations`, applies only migrations not yet recorded,
   executes their statements and returns the table list.
6. Verifies `GET <PUBLIC_URL>/api/health` (`ok`, `db`) and compares SHA-256 of every public file
   (all web files except dotfiles such as `.htaccess`) with the local copy.
7. Runs `scripts/api-smoke.ps1 -Base <PUBLIC_URL>/api/` (43 checks: auth, tokens, score
   validation, leaderboard, login search, custom maps with bonusRates/spawns/lifetime/delete and enemyCounts, AI generation description validation, logout), then calls the temporary installer with `action=cleanup`
   which deletes `bc_users` rows with `username LIKE 'smoke\_%'` (cascades to their tokens/scores).
8. Removes the temporary installer over FTP in `finally` (also on failure).
9. Optional hooks: `-UpdateApiBaseUrl` PUTs the GitHub variable `API_BASE_URL`; `-ReleaseTag`
   creates `refs/tags/<tag>` at the local `HEAD` commit (must be pushed).

## User migration (`scripts/migrate-users.ps1`)

Prerequisite: the new host is installed first (schema exists). `migrate.env` (git-ignored, copy
from `migrate.env.example`) holds both ends:

- `OLD_FTP_*`, `OLD_PUBLIC_URL` — the current host (`co542363.tw1.ru`, `public_html/battlecity`);
- `NEW_FTP_*`, `NEW_PUBLIC_URL` — the new host;
- `MIGRATE_TOKENS=1|0` — also copy active sessions (keeps signed-in clients signed in).

Steps performed:

1. Uploads `scripts/hosting/export-data.php` as `api/_export_<id>.php` to the old host (token
   replaced), fetches `?t=<token>&tokens=1|0` over HTTPS. The exporter reads the old server's own
   `api/config.php` and returns JSON: `bc_users` (id, username, password_hash, created_at),
   `bc_scores` (id, user_id, score, stage, kills, result, created_at), non-expired `bc_tokens`,
   `bc_custom_maps` (id, user_id, author, title, map_rows, bonus_rates, bonus_spawns, bonus_lifetime, enemy_counts, created_at) and `bc_migrations`, skipping
   any table that does not exist.
2. Saves the raw JSON as a private backup in `.local\migration-backup-<timestamp>.json`
   (git-ignored; contains password hashes and session hashes) and removes the exporter from the
   old host.
3. Uploads `scripts/hosting/import-data.php` as `api/_import_<id>.php` to the new host, gzips the
   JSON and POSTs it (`Content-Encoding: gzip`). The importer runs in one transaction:
   - users: existing username → updates `password_hash` and maps the old id to the existing id;
     otherwise inserts with the old `id` when free (or a new id), keeping `created_at`;
   - scores: inserts rows mapped to the new user id, skipping exact duplicates
     (user_id, score, stage, kills, result, created_at) so re-running is safe;
   - tokens: `INSERT IGNORE` non-expired, still-valid tokens for mapped users;
   - custom maps: copy author, title, rows, bonus_rates, bonus_spawns, bonus_lifetime, enemy_counts and created_at, mapping the uploader user id when
     present, skipping exact duplicates so re-running is safe;
   - migration names: `INSERT IGNORE` into `bc_migrations` when the table exists;
   - returns counts of inserted/updated/skipped rows.
4. Deletes the importer, checks `/api/health` and prints the top 5 leaderboard rows from the new
   host.
5. `finally` removes both temporary scripts over FTP even when a step fails.

Options: `-ConfigFile <path>`, `-DryRun`, `-SkipTokens`.

## APK release after moving

1. Make sure `main` is pushed (the tag is created at local `HEAD`).
2. Ensure `GITHUB_TOKEN` in `deploy.env` has repo write access.
3. Run `scripts\install-hosting.ps1 -UpdateApiBaseUrl -ReleaseTag v0.7.0` (or create the tag
   manually after updating the GitHub variable).
4. CI builds a release-signed APK with `web/config.js` containing the new
   `https://<new>/battlecity/api/`, verifies the signature with `apksigner` and publishes
   `BattleCity-<tag>.apk`. Installed users update over the old APK because the release keystore is
   unchanged (`D:\work\AILearning\Battlecity-release-key`).

## Grafana Cloud monitoring

The host does not run Grafana itself (FTP-only shared hosting cannot run daemons); instead the
PHP API exposes a small Prometheus-format exporter and Grafana Cloud scrapes it:

- Endpoint: `GET <PUBLIC_URL>/api/metrics` (public HTTPS, no redirects), protected by
  `Authorization: Bearer <METRICS_TOKEN>`. The token lives in `api/config.php` under
  `metrics.token` and in `.local/metrics-token.txt` (git-ignored). Empty token disables the
  endpoint (404); missing/wrong token returns 401; valid requests return
  `text/plain; version=0.0.4` with `Cache-Control: no-store`.
- Setup in Grafana Cloud: **Connections -> Metrics Endpoint** integration, create a scrape job
  with the URL above, authentication **Bearer Token** (paste the token without the `Bearer `
  prefix), interval 1 minute, then Test connection and Save. Grafana Cloud requires auth on the
  scrape target, so an unauthenticated public URL is rejected.
- Exposed series: `battlecity_up`, `battlecity_info`, `battlecity_db_up`,
  `battlecity_users_total`, `battlecity_scores_total{mode}`, `battlecity_scores_max`,
  `battlecity_scores_last_24h`, `battlecity_active_tokens`, `battlecity_migrations_applied`,
  `battlecity_last_score_timestamp_seconds`, `battlecity_last_user_timestamp_seconds`, and
  survival-map counters from `bc_map_runs` (`battlecity_map_runs_total{source,provider}`,
  `battlecity_map_attempts_total`, `battlecity_map_latency_ms_total`,
  `battlecity_map_errors_total`), plus host gauges from `api/src/Host.php`:
  `battlecity_host_cpu_cores`, `battlecity_host_cpu_usage_percent`, `battlecity_host_load1/5/15`,
  `battlecity_host_memory_total_bytes`, `battlecity_host_memory_used_bytes`,
  `battlecity_host_memory_available_bytes`, `battlecity_host_memory_used_percent`,
  `battlecity_host_disk_total_bytes`, `battlecity_host_disk_used_bytes`,
  `battlecity_host_disk_free_bytes`, `battlecity_host_disk_used_percent`.
- `bc_map_runs` is created by migration `003_metrics.sql` (shipped by the normal installer);
  `generate_survival_map()` records one row for HTTP and MCP calls, and telemetry failures are
  swallowed/logged so they can never break map generation. No usernames, password hashes,
  session tokens or provider keys are exposed.
- Deploying this feature only changes the API (`api/index.php`, `api/src/Db.php`,
  `api/src/Maps.php`, `api/src/Host.php` for host CPU/RAM/disk gauges), the migration, and
  `api/config.php`'s `metrics` block; the web client and APK do not need rebuilding. When updating an existing host, deploy the API files atomically over
  FTP, add `metrics.token` to its config, apply pending migrations, then check:
  `GET /api/metrics` -> 401 without token, 200 + `battlecity_db_up 1` with the token. For model
  monitoring (`docs/MONITORING.md`), deploy `api/src/Monitor.php` + updated `api/index.php`,
  `api/mcp.php`, `api/src/Maps.php`, add `monitoring.token`/email/pricing to the config, apply
  `004_model_monitoring.sql`, then verify `/api/monitoring?action=summary` returns 401 without the
  token and 200 with it; deploy the Cloudflare Worker cron `0 9 * * 1` (Monday 09:00 UTC) with
  `MONITOR_URL`/`MONITOR_TOKEN` secrets and configure `monitoring.email` (Resend/SMTP; host
  `mail()` is blocked).
- Dashboard: import `docs/grafana/battlecity-dashboard.json` in Grafana (**Dashboards -> New ->
  Import**) and pick the stack's `grafanacloud-<stack>-prom` datasource. It contains 30 panels
  (uptime/DB, users/sessions, scores/mode/24h/max, migrations, AI map runs/fallback/latency/
  attempts/errors, AI model requests/latency/cost/tokens, MCP tool call totals/errors/by-tool/
  avg latency, time since last score/registration, host CPU/RAM/disk gauges and host usage time
  series). Alert rule examples and import notes are in `docs/grafana/README.md`.

## Maintenance rule (future features)

Whenever a feature changes what is deployed, update the pipeline and this document in the same PR:

- **New web assets** (files/folders under `web/`) are picked up automatically by the installer's
  recursive scan; just make sure they live under `web/` and are not secrets.
- **New API files** under `api/` are uploaded automatically; never place secrets there except the
  server-generated `api/config.php`, and add any new non-shipped helper to the installer's
  exclusion list (`config.php`, `config.example.php`, `migrate.php`).
- **New DB migrations**: add `db/migrations/NNN_name.sql` with statements separated by `;` (no
  semicolons inside statements/comments). The installer bundles every `*.sql` file and applies
  those missing from `bc_migrations`, so new tables/columns ship automatically.
- **New tables or columns with user data** must be added to `scripts/hosting/export-data.php`
  (query) and `scripts/hosting/import-data.php` (mapping/insert, dedupe) so migration keeps
  moving new data; document the order of tables there (users first).
- **New API config keys / environment**: extend `Build-ConfigPhp` in
  `scripts/install-hosting.ps1` and document the new key in `deploy.env.example`. Current blocks:
  `db`, `token_days`, `cors_origins`, `map_ai` (`providers` list built from `GEMINI_API_KEY`,
  `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `CEREBRAS_API_KEY`, `MISTRAL_API_KEY`,
  `SAMBANOVA_API_KEY` and optional `MAP_AI_URL/KEY/MODEL`),
  `mcp` (bearer token from `MCP_TOKEN` for `/api/mcp.php`), `metrics` (bearer token from
  `METRICS_TOKEN` for the Grafana Cloud Prometheus endpoint `GET /api/metrics`), `monitoring`
  (`MONITOR_TOKEN`, `MONITOR_EMAIL`, `MONITOR_BUDGET_USD`, optional `MONITOR_RESEND_KEY` for the
  per-model monitoring API, agent access, weekly report and immediate alerts — see
  `docs/MONITORING.md`). If a new feature needs another secret,
  add it to `deploy.env.example` and this list at the same time.
- **New CORS origins / client origins**: update the default origin list and `deploy.env.example`.
- **New client-side endpoints or host path assumptions**: keep the web client using relative
  `api/` and `web/config.js = ""`; if an absolute base is required, document it for the
  `API_BASE_URL` variable.
- **Cache-busting releases**: the live host serves `.js`/`.css` with
  `Cache-Control: max-age=31536000` even though `web/.htaccess` asks for `no-cache`; `index.html`
  is `no-cache`. Every relative ES-module import in `web/js/*.js` and the `<link>`/`<script>`
  queries in `web/index.html` therefore carry `?v=<version>`. Bump `package.json`,
  `web/js/version.js`, `web/index.html` (including the `#install-app` APK download link), every
  module import query and README/tag examples together; run `node scripts/check-version.mjs`
  (also run in the Android workflow).
- **Pipeline changes**: validate with `-DryRun`, `php -l scripts/hosting/*.php`, an install test
  on a staging database/host, and update the M13 entry in `docs/PLAN.md`.
- **Moving hosts**: run `install-hosting.ps1` on the new host, then `migrate-users.ps1`, then
  release a new tag with `-UpdateApiBaseUrl`; keep the old host alive until the new one is
  verified, then redirect or shut it down.

## Manual verification checklist after install/move

- `GET <PUBLIC_URL>/` returns 200 and shows the start menu; Hard refresh if an old bundle is cached.
- `GET <PUBLIC_URL>/api/health` → `{"ok":true,"db":true}`.
- `GET <PUBLIC_URL>/api/config.php`, `/api/src/Db.php`, `/api/migrate.php` → 403/404.
- `scripts/api-smoke.ps1 -Base <PUBLIC_URL>/api/` passes, leaderboard has no `smoke_*` rows.
- Editor map AI generation (`api/src/EditorMaps.php`, `POST /api/maps/custom/generate`,
  editor AI chat panel) uses the existing `map_ai` providers and `mcp.token`; no new config keys
  or DB migrations are needed. Deploy `api/src/EditorMaps.php`, `api/index.php`, `api/mcp.php`
  and the updated web client assets; verify `/api/maps/custom/generate` with a description and
  check MCP `tools/list` includes the three editor tools. The endpoint returns `/api/maps/custom/generate`
  map rows plus generated `enemyCounts` (basic/fast/armor/armata), `bonusRates`, `bonusLifetime`
  and `bonusSpawns`.
- Sign up / sign in on the site, save a score, leaderboard updates.
- `POST <PUBLIC_URL>/api/maps/survival` returns valid rows (`meta.source` = `ai` with a configured
  `map_ai.key`, otherwise `fallback`); the MCP endpoint answers `initialize`/`tools/list` with the
  configured `mcp.token` and rejects requests without it.
- `audio/stage-start.mp3` plays on stage start; Help/Pause/EXIT work.
- New APK (if released) contains `assets/public/config.js` with the new API URL and installs over
  the previous version.

## Local / current state

- Current live host: `https://co542363.tw1.ru/battlecity/`, API `.../battlecity/api/`,
  deploy path `public_html/battlecity/` (FTP only, MySQL local-only).
- Release keystore backup (outside repo): `D:\work\AILearning\Battlecity-release-key`.
- Local dev: `scripts/deploy-local.ps1` (`http://localhost:8090/`), API smoke
  `scripts/api-smoke.ps1`.
