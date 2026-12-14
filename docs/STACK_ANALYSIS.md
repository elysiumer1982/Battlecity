# BattleCity: stack analysis (step 1: planning)

Status: draft for review. No code, no GitHub repo, no deployment yet.

## 1. Target

Reference: "Tank Classic: Battle City 1990" (Google Play, `com.tank.classic.battle.city1990`).
Features listed on the store page that define the scope:

- 8-bit tile maze, one player tank, defend the Eagle base (one hit = game over)
- destructible brick walls, steel walls (need Star upgrade), water, ice, bushes
- 4 enemy types (basic, fast, power, armor), 20 enemies per stage
- power-ups: Star, Helmet, Grenade, Clock, Shovel
- 100+ maps, optional map editor

Scope note: we build our own implementation with original sprites, sounds and level data.
Do not extract assets or levels from the Play Store app or the original arcade game.

## 2. Host facts (verified from project docs, not from a live probe)

From `D:\work\ai-agent\AGENTS.md`, the same host serves the ai-agent app:

| Item | Value |
|---|---|
| Web host | `https://co542363.tw1.ru`, document root `public_html/` |
| Web server | Apache 2.4.52, `mod_rewrite`, `.htaccess` honored |
| PHP | 8.2.36 (exec, proc_open enabled, 800 s max execution, 1 GB memory) |
| Database | MySQL 8.4.11 on the same host (`localhost`) |
| Node / Java / Python | not available (Java blocked, Python returns 403, no Node) |
| Deploy | FTP only (plain FTP, port 21). No SSH, no SFTP, no git on host |

Consequences:

- Anything that runs on the server must be PHP. Game client is static files.
- Build tools (Node, JDK, Android SDK) must run on the dev machine, and only their output is uploaded.
- FTP is cleartext. Credentials stay in a git-ignored file, as for ai-agent. Ask the host for SFTP or FTPS.
- A partial FTP upload can truncate a live file. Use upload to `<file>.new`, verify, then rename.

## 3. Options per layer

### 3.1 Backend and database

| Option | Pros | Cons |
|---|---|---|
| **PHP 8.2 + MySQL 8.4 (plain PDO, JSON API)** | Already on host, same tooling as ai-agent, no new runtime | No framework by default; keep the code small |
| Laravel / Slim on PHP | Routing, validation, migrations out of the box | Composer needed on host or vendor folder upload; larger surface |
| Node + Express/Fastify | Same language as web client | Not on host; would need a second host or a different provider |
| Firebase / Supabase | No backend to write | Leaves the existing host; cloud data outside our infrastructure |

**Recommendation: plain PHP 8.2 with PDO and a small router, MySQL 8.4.** The API is small (auth, scores, saves, maps). Composer is only used locally for dev tools; vendor code can be uploaded if we add a library.

### 3.2 Web frontend

| Option | Pros | Cons |
|---|---|---|
| **Vanilla JS (ES modules) + Canvas 2D, no build** | Deploys as-is over FTP; no Node needed on host or dev box | Manual structure; we write our own game loop |
| TypeScript + Vite | Types, bundling | Needs Node on dev machine (not installed yet) |
| Phaser 3 | Ready tilemap, sprites, input | Large dependency for a 13×13 tile game; API surface to learn |

**Recommendation: vanilla JS modules and Canvas 2D.** The game is a fixed tile grid with simple AI. If we need types later, add TypeScript with a build step on the dev machine; the output is still static files.

### 3.3 Android app

| Option | Pros | Cons |
|---|---|---|
| **Capacitor (WebView shell around the same web client)** | One game codebase for web and Android; API shared; APK from Android Studio | WebView performance is fine for 2D tiles, but input latency needs testing on device |
| Kotlin + Android Canvas (native rewrite) | Best control, offline-first | Game logic written twice (JS web, Kotlin); two sets of bugs |
| Kotlin Multiplatform for logic | Shared logic | Overhead for a small game |

**Recommendation: Capacitor.** It needs Node and JDK 17 plus Android SDK on the dev machine (none installed now). Put the game logic in the web client; the Android app loads it locally and calls the same HTTPS API.

Native-only concerns to check on a device: touch controls, audio latency, back button, screen rotation lock.

### 3.4 API style and auth

- JSON over HTTPS under `/battlecity/api/`.
- Auth: username + password (`password_hash` / `password_verify`), then a bearer token stored in MySQL (random 32-byte token, hashed in DB). Cookies are not used so the Android WebView and web client share one flow.
- CORS allowlist for the Capacitor origin (`https://localhost`, `capacitor://localhost`) and our web origin only.
- Server-side validation of every score submission: the client sends the run log (inputs per tick, RNG seed), the server replays or bounds it. At minimum: score and stage must be within limits.

### 3.5 Data model (first pass)

- `users` (id, username unique, password_hash, created_at)
- `tokens` (id, user_id, token_hash, created_at, expires_at)
- `levels` (id, name, width, height, grid text, author_id nullable, is_official)
- `scores` (id, user_id, level_id, score, stage, created_at, run_checksum)
- `saves` (user_id, level_id, state JSON, updated_at) for resume

Migrations: numbered SQL files in `db/migrations/`, applied by a PHP script (`/battlecity/api/migrate.php`, admin-only, token protected). Run locally first.

## 4. Pipeline

Stages with the gate for each:

1. **Planning**: this document, plus `docs/PLAN.md` (milestones, tickets). Gate: user approves stack.
2. **Execution**: feature branches (`feat/...`), small commits, `.gitignore` for `ftp.env`, `config.php`, `vendor/`, `node_modules/`, APK outputs.
3. **Validation / review**:
   - PHP: `php -l` on every file; PHPUnit for API units (after Composer is installed locally).
   - JS: unit tests for game logic with Vitest or a plain Node test runner (after Node is installed).
   - Local run: `php -S 127.0.0.1:8090` against a local MySQL (MariaDB already used by ai-agent on 3307 can be reused, with a separate database).
   - Manual playtest checklist on desktop browser and on an Android device.
   - Pull request on GitHub; self-review checklist before merge to `main`.
4. **Deployment**:
   - Web: build (if any) locally, upload to `public_html/battlecity/` using `<file>.new` then rename. Smoke test: `GET /battlecity/` and `GET /battlecity/api/health`.
   - DB: run migrations through the deployed migrate script, after a backup export.
   - Android: `./gradlew assembleRelease` locally, signed APK stored outside git, uploaded to `public_html/battlecity/download/`.
   - Rollback: keep previous build folder as `battlecity.prev/` until smoke tests pass.

## 5. Tooling gaps on this machine

| Needed | Status |
|---|---|
| PHP 8.4 CLI | present (WinGet `PHP.PHP.NTS.8.4`, used by ai-agent) |
| Git + Git Credential Manager | present (`AiAdvent` repo uses it) |
| GitHub CLI (`gh`) | not installed; repo can be created through the GitHub API with the same account |
| Composer | not installed |
| Node LTS | not installed |
| JDK 17 + Android SDK | not installed |
| MariaDB / MySQL for dev | MariaDB 11.4 present for ai-agent (port 3307) |

Installing Node, JDK and the Android SDK changes the system, so they need your approval first.

## 6. Decisions needed

1. Approve the stack: PHP 8.2 + MySQL 8.4 backend, vanilla JS + Canvas web client, Capacitor Android wrapper.
2. Hosting path: `https://co542363.tw1.ru/battlecity/` (under the existing site), or a separate subdomain if one is available.
3. GitHub repo name (e.g. `BattleCity`) under the same account as `AiAdvent`, public or private.
4. Install approval for Node LTS, Composer, JDK 17 and Android SDK on this machine.
5. Scope for the first milestone: single player, 3 stages, scores; or the full 100-map set later via editor.

## 7. Next steps after approval

1. Create `D:\work\AILearning\BattleCity` git repo, `.gitignore`, `README.md`.
2. Create GitHub repo and push `main`.
3. Write `docs/PLAN.md` with milestones: M1 playable web game, M2 API + scores, M3 Android build, M4 deploy.
4. Start M1 on a feature branch.
