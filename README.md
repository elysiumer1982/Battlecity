# BattleCity

A tank-defence game in the spirit of the 1990 8-bit classic: protect the Eagle base, clear every enemy in each stage, collect power-ups.

- **Web**: plain JavaScript (ES modules) + Canvas 2D, no build step. Served as static files.
- **Backend**: PHP 8.2 + MySQL 8.4 JSON API (accounts, scores, saves).
- **Android**: Capacitor WebView shell around the same web client, APK built in GitHub Actions and attached to GitHub Releases.
- **Scope v1**: 3 stages, single player, scores.

Planning docs: [`docs/STACK_ANALYSIS.md`](docs/STACK_ANALYSIS.md), [`docs/PLAN.md`](docs/PLAN.md), [`docs/API.md`](docs/API.md).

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

## API

`GET /api/health`, `POST /api/register`, `POST /api/login`, `POST /api/logout`, `GET /api/me`, `POST /api/scores`, `GET /api/scores`.

Full request/response reference and validation rules: [`docs/API.md`](docs/API.md).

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
