# BattleCity API

JSON over HTTP, served next to the web client at `/api/`.

- Local: `http://localhost:8090/api/`
- Host: `https://<host>/battlecity/api/`

All responses are JSON. Errors use `{ "error": "message" }` with status `400`, `401`, `404`, `409`, `422` or `500`.

## Auth

`POST /register` and `POST /login` return a bearer token. Send it on protected calls:

```
Authorization: Bearer <64 hex chars>
```

Tokens are random 32 bytes, stored as SHA-256 hashes in `bc_tokens`, and expire after 30 days (`token_days` in `api/config.php`). Logout deletes the token server-side.

## Endpoints

| Method | Path | Auth | Body / query | Success |
| --- | --- | --- | --- | --- |
| GET | `/health` | no | - | `200 {"ok":true,"db":true}` |
| POST | `/register` | no | `{"username":"...","password":"..."}` | `201 {"token":"...","user":{"id":1,"username":"..."}}` |
| POST | `/login` | no | `{"username":"...","password":"..."}` | `200` same as register |
| POST | `/logout` | yes | - | `200 {"ok":true}` |
| GET | `/me` | yes | - | `200 {"user":{"id":1,"username":"..."}}` |
| POST | `/scores` | yes | `{"score":1200,"stage":2,"kills":9,"result":"gameover","mode":"campaign"}` | `201 {"id":1,"rank":1,"username":"..."}` |
| GET | `/scores` | no | `?limit=10` (1-50), optional `&username=<login>` | `200 {"scores":[{"username":"...","score":1200,"stage":2,"kills":9,"result":"gameover","mode":"campaign","created_at":"...","rank":1}],"username":null}` |
| POST | `/maps/survival` | no | `{"theme":"...","difficulty":1}` (both optional) | `200 {"ok":true,"rows":["...17 rows..."],"meta":{"source":"ai|fallback","provider":"gemini","model":"...","theme":"...","seed":123,"attempts":1,"stats":{...}}}` |
| GET | `/maps/custom` | no | `?limit=24` (1-50) or `?id=1` | `200 {"maps":[{"id":1,"title":"...","author":"...","rows":["...17 rows..."],"created_at":"..."}]}` or `200 {"map":{...}}`; unknown id `404` |
| POST | `/maps/custom` | optional | `{"title":"My map","author":"guest","rows":["...17 rows..."]}` | `201 {"ok":true,"map":{"id":2,"title":"...","author":"...","rows":[...],"created_at":"..."}}` |

## Validation

Registration:

- `username`: 3-20 characters, `A-Z a-z 0-9 _`
- `password`: 8-72 characters
- duplicate username: `409`

Score:

- optional `mode`: `campaign` (default) or `survival`
- shared: `score` non-negative integer, `stage` and `kills` integers, `result` = `gameover` or `victory`,
  `score <= kills * 400`
- campaign: `score <= 24000`, `stage 1..3`, `kills <= 60`, kills fit the cumulative stage limit
  (`stage 1: 20`, `stage 2: 40`, `stage 3: 60`), `victory` requires stage 3 and 60 kills
- survival: `score <= 2040000`, `stage 1..255`, `kills <= 5100`, `kills <= stage * 20`,
  `result` must be `gameover` (survival is endless, there is no victory)

Leaderboard:

- one row per player: the best run, earliest run wins a tie
- sorted by score descending (ties by earliest run)
- `limit` is clamped to 1-50
- rows include `rank` (1-based global rank) and `mode` so the UI can show `S<stage>` for campaign
  and `SV<stage>` for survival
- optional `username` query trims to 20 chars and filters rows by case-insensitive login
  substring; `rank` is still the player's rank on the full board and the response echoes the
  filter as `username` (`null` when unfiltered). Unknown logins return `{"scores":[],"username":"..."}`.

## Custom maps (map editor)

`POST /maps/custom` stores a user-created 17x13 map from the in-game map editor so everyone
can load and play it; `GET /maps/custom` lists up to `limit` (1-50, default 24) newest-first
maps with their rows, and `?id=<id>` returns one map. Authentication is optional: uploads with
a valid Bearer token are credited to the signed-in username; guest uploads use `author`
(default `guest`).

Validation:

- `rows`: exactly 17 strings of 13 characters from `. B S W T I E`
- exactly one eagle `E`, fixed at row 16 col 6
- all enemy spawns `(0,0) (0,6) (0,12)`, player spawn `(16,9)` and ally spawn `(16,3)` must be `.`
- every non-steel/eagle tile must be reachable from every one of those five spawns through
  non-`S/E` tiles (bricks are destructible; water counts as passable because Frost freezes it
  into ice), and the eagle must have at least one reachable non-steel neighbor (not completely
  sealed by steel)
- `title`: 1-40 characters (control characters collapsed/trimmed)
- guest `author`: 1-20 characters `A-Z a-z 0-9 _ . -` (whitespace allowed), default `guest`
- uploads are rate limited to 20 per 10 minutes per IP (`429` when exceeded)
- custom maps are community/unranked content: playing one does not submit a score

## Survival maps and MCP

`POST /maps/survival` generates a random 17x13 survival map with the configured LLM
(`map_ai` in `api/config.php`: ordered OpenAI-compatible providers, first valid map wins;
local fallback when all fail). The generated map is repaired/validated strictly (fixed base
rows 15/16, spawn cells, tile counts, reachability from every spawn, open area around spawns); invalid
model output is retried with validation feedback and finally replaced by a procedural fallback
map, so the endpoint always returns a playable map (`meta.source` = `ai` or `fallback`). The
endpoint is throttled per IP to 20 requests per minute.

The same generator is exposed as a stateless MCP endpoint at `api/mcp.php`
(Streamable HTTP JSON-RPC 2.0, `Authorization: Bearer <mcp.token>`):

- `create_survival_map {theme?, difficulty?}` → `{rows, meta}`
- `validate_survival_map {rows}` → `{valid, errors, stats}`
- `get_map_prompt {}` → system/spec prompts, theme list, example user prompt

Methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`.
See `docs/MAPS.md` for the prompt and validation rules.

## Deployment notes

- `api/config.php` is git-ignored; start from `api/config.example.php`.
- `api/.htaccess` blocks `src/`, `config.php` and `migrate.php` over HTTP, forwards the `Authorization` header to PHP, and routes requests to `index.php`.
- CORS origins are listed in `cors_origins` (local web, Capacitor WebView).
- Apply schema changes with `php api/migrate.php`; applied files are recorded in `bc_migrations`.
