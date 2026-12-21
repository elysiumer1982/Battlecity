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
| GET | `/maps/custom` | optional | `?limit=24` (1-50) or `?id=1`; Bearer token adds `mine` | `200 {"maps":[{"id":1,"title":"...","author":"...","rows":["...17 rows..."],"bonusRates":{"star":12,"helmet":3,"clock":3,"grenade":3,"shovel":3,"life":3,"frost":3,"melt":3},"bonusSpawns":[[row,col],...],"bonusLifetime":24,"enemyCounts":{"basic":14,"fast":4,"armor":2,"armata":0},"mine":false,"created_at":"..."}]}` or `200 {"map":{...}}`; unknown id `404` |
| POST | `/maps/custom` | optional | `{"title":"My map","author":"guest","rows":["...17 rows..."],"bonusRates":{...},"bonusSpawns":[[1,1]],"bonusLifetime":45,"enemyCounts":{"basic":3,"fast":2,"armor":1,"armata":2}}` (all settings optional) | `201 {"ok":true,"map":{"id":2,"title":"...","author":"...","rows":[...],"bonusRates":{...},"bonusSpawns":[[1,1]],"bonusLifetime":45,"enemyCounts":{"basic":3,"fast":2,"armor":1,"armata":2},"mine":true,"created_at":"..."}}` |
| POST | `/maps/custom/generate` | no | `{"description":"frozen lake with 30 fast enemies, 4 Armata tanks, frequent star bonuses lasting 45s"}` (1-500 chars) | `200 {"ok":true,"title":"...","rows":["...17 rows..."],"enemyCounts":{"basic":8,"fast":18,"armor":4,"armata":4},"bonusRates":{"star":20,"helmet":4,...},"bonusLifetime":45,"bonusSpawns":[[row,col],...],"meta":{"source":"ai|fallback","provider":"gemini-proxy","model":"...","description":"...","seed":123,"attempts":1,"stats":{...}}}`; invalid/empty/too-long description `422`; rate limit `429` |
| DELETE | `/maps/custom?id=2` (or JSON `{"id":2}`) | yes | owner only | `200 {"ok":true,"deleted":2}`; missing/revoked token `401`; not found or not owned `404` |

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
maps with their rows, bonus rates and `mine` flag, and `?id=<id>` returns one map. Authentication
is optional: uploads and reads with a valid Bearer token are credited to the signed-in user;
`mine` is `true` only when the authenticated viewer owns that map. Guest uploads use `author`
(default `guest`) and cannot be deleted. `DELETE /maps/custom` requires a valid Bearer token and
deletes only a map owned by that user (`?id=<id>` query or JSON `{"id":<id>}` body); other users'
maps return `404` without revealing whether the id exists.

`bonusRates` stores the map's own per-bonus drop chances as integer percentages `0-100` per
killed enemy for all eight keys (`star`, `helmet`, `clock`, `grenade`, `shovel`, `life`, `frost`,
`melt`). The total must be `100` or less; the remainder is the chance of no drop. Missing/null
`bonusRates` on upload (and legacy rows with SQL `NULL`) default to `star: 12` and `3` for each
of the other seven bonuses (total 33). Custom games roll a bonus on every enemy kill using the
map's rates; campaign and survival keep the classic every-third-enemy drops and weighted mix.

`bonusSpawns` is an optional list of unique `[row,col]` pairs marking bonus spawn places on
empty `.` or ice `I` tiles (never locked spawn tiles). When marked, custom drops spawn at those
places in row-major rotation, skipping occupied/blocked places and falling back to the classic
random free-tile placement when none are marked or none are available. Missing/null (and legacy
rows) default to `[]` (always random).

`bonusLifetime` is the optional number of seconds a bonus stays on the map before disappearing,
an integer `1-600`; missing/null and legacy rows default to `24`.

`enemyCounts` stores per-type enemy counts as integers `0-100` for `basic`, `fast`, `armor`, and
`armata` keys with a total of `1-100` enemies. Missing/null and legacy rows default to
`{"basic":14,"fast":4,"armor":2,"armata":0}` (20 enemies, matching the classic stage-one mix;
`armata` is optional on upload and defaults to 0 for older clients, but is always returned).
Armata is a big red 3-HP heavy enemy that periodically breaks down (stops and shows smoke) and
sometimes fires at another enemy tank. Custom games spawn exactly these counts shuffled per run,
show the custom total in the HUD, and end in victory after every enemy is destroyed; campaign and
survival keep their classic 20-enemy stages plus a rare Armata chance by stage.

### AI-generated editor maps

`POST /maps/custom/generate` accepts a free-form `description` (1-500 characters after control
characters/whitespace are normalized) and asks the shared `map_ai` provider failover to design a
workable custom map AND its gameplay settings matching it. The response includes a clean 1-40
character `title`, validated `rows`, `enemyCounts` (basic/fast/armor/armata counts, total 1-100),
`bonusRates` (8 keys `0-100`, total <=100), `bonusLifetime` (1-600 seconds), `bonusSpawns`
(valid `[row,col]` pairs on empty/ice tiles, `[]` for random) and `meta` (`source: ai|fallback`,
provider/model, attempts, seed, stats). Invalid model output—layout or settings—is repaired
(fixed eagle/spawns/sealed eagle), retried with validator errors as feedback, and finally
replaced by a validated local fallback whose settings are derived from the description keywords,
so the endpoint always returns an upload-valid map bundle. Generation is rate limited to 20
requests per 10 minutes per IP (`429`). It is not authenticated and never stores or uploads a map:
the editor loads rows + suggested title + generated enemy/bonus settings (including any bonus
spawn markers), the user edits anything, and explicitly uploads if they want to keep it. Prompt
rules, long-term invariants and MCP tools are documented in `docs/MAPS.md`.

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
- `bonusRates` when supplied: a JSON object with all 8 bonus keys; each value an integer `0-100`;
  total across keys `<= 100`; lists, strings, non-integers, negative/>100 values, missing keys and
  totals above 100 return `422`
- `bonusSpawns` when supplied: a JSON array of `[row,col]` integer pairs; unique, within the
  17x13 map, and on empty `.` or ice `I` tiles (not on locked spawn/eagle tiles; brick, steel,
  water and bush tiles are rejected); invalid entries or tiles return `422`
- `bonusLifetime` when supplied: an integer `1-600` seconds; strings, non-integers and
  out-of-range values return `422`
- `enemyCounts` when supplied: a JSON object with required keys `basic`, `fast`, `armor` and
  optional `armata` (default 0) as integers `0-100` whose total is `1-100`; lists, strings,
  non-integers, negatives, missing `basic`/`fast`/`armor` keys and totals outside `1-100` return `422`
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
- `create_editor_map {description}` -> `{title, rows, enemyCounts, bonusRates, bonusLifetime, bonusSpawns, meta}` (validated map-editor map + settings from a 1-500 char description; never saves/uploads)
- `validate_editor_map {rows}` -> `{valid, errors, stats}` (custom/editor map rules)
- `get_editor_map_prompt {}` -> system/spec prompts, long-term rules, example and output format

Methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`.
See `docs/MAPS.md` for the prompt and validation rules.

## Deployment notes

- `api/config.php` is git-ignored; start from `api/config.example.php`.
- `api/.htaccess` blocks `src/`, `config.php` and `migrate.php` over HTTP, forwards the `Authorization` header to PHP, and routes requests to `index.php`.
- CORS origins are listed in `cors_origins` (local web, Capacitor WebView).
- Apply schema changes with `php api/migrate.php`; applied files are recorded in `bc_migrations`.
