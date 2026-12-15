# BattleCity Gemini proxy Worker

A small Cloudflare Worker (free plan, 100k requests/day) that lets the BattleCity API use Google
Gemini even when the API host is in a region Gemini rejects. The Worker runs on Cloudflare's
network, holds the Gemini key as a secret and forwards only restricted OpenAI-compatible chat
completion requests from our API.

## Endpoints

- `GET /health` → `{"ok":true,"service":"battlecity-gemini-proxy"}` (no auth)
- `POST /v1/chat/completions` (also `/chat/completions`):
  - requires `Authorization: Bearer <PROXY_TOKEN>`
  - only accepts `model` starting with `gemini-` and non-empty `messages`
  - forwards `{model, messages, temperature, max_tokens (<= 4000), stream: false,
    response_format?}` to `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`
    with `Authorization: Bearer <GEMINI_API_KEY>`
  - returns the upstream status and body

Secrets (set on the Worker, never in the repo or request):

- `GEMINI_API_KEY` — Gemini API key from AI Studio
- `PROXY_TOKEN` — random 48-hex bearer token shared with the BattleCity API provider

## Deploy (automated)

1. Create a free Cloudflare account and API token: dashboard → My Profile → API Tokens →
   Create Token → template **Edit Cloudflare Workers** (needs Workers Scripts: Edit).
   Save it to `..\.local\cloudflare.token` (single line).
2. Copy your Account ID (Workers & Pages page, right sidebar) into
   `..\.local\cloudflare.account` (optional if the token can list accounts).
3. Ensure `..\.local\gemini.key` contains the Gemini API key.
4. From the repository root run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\deploy-cloudflare-worker.ps1 -UpdateHostConfig -RemoveGoProvider
   ```

The script deploys with `wrangler` (via `npx`), uploads both secrets, checks `/health`, checks that
unauthenticated calls return 401, runs one real Gemini chat request through the Worker, prepends
the `gemini-proxy` provider to the local and host `api/config.php` (backing up the host config in
`.local\host-config-backup-*.php`), and optionally removes `opencode-go`.

Useful flags: `-DryRun`, `-WorkerName <name>`, `-UpdateHostConfig`, `-RemoveGoProvider`.
Files written under `.local/`: `worker-token.txt`, `worker-url.txt`, `cloudflare.account`.
