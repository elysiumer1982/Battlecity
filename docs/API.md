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
| POST | `/scores` | yes | `{"score":1200,"stage":2,"kills":9,"result":"gameover"}` | `201 {"id":1,"rank":1,"username":"..."}` |
| GET | `/scores` | no | `?limit=10` (1-50) | `200 {"scores":[{"username":"...","score":1200,"stage":2,"kills":9,"result":"gameover","created_at":"..."}]}` |

## Validation

Registration:

- `username`: 3-20 characters, `A-Z a-z 0-9 _`
- `password`: 8-72 characters
- duplicate username: `409`

Score:

- `score`: integer `0..24000` (3 stages x 20 enemies x 400 points)
- `stage`: integer `1..3`
- `kills`: integer `0..60`
- `result`: `gameover` or `victory`
- `score <= kills * 400`
- `kills` cannot exceed the cumulative stage limit (`stage 1: 20`, `stage 2: 40`, `stage 3: 60`)
- `victory` requires stage 3 and 60 kills

Leaderboard:

- one row per player: the best run, earliest run wins a tie
- sorted by score descending
- `limit` is clamped to 1-50

## Deployment notes

- `api/config.php` is git-ignored; start from `api/config.example.php`.
- `api/.htaccess` blocks `src/`, `config.php` and `migrate.php` over HTTP, forwards the `Authorization` header to PHP, and routes requests to `index.php`.
- CORS origins are listed in `cors_origins` (local web, Capacitor WebView).
- Apply schema changes with `php api/migrate.php`; applied files are recorded in `bc_migrations`.
