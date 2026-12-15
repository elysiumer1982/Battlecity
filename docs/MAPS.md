# Survival maps (GLM + MCP)

Survival mode generates a new 13x13 map at the start of every stage. Generation happens on the
API (`api/src/Maps.php`, endpoint `POST /api/maps/survival`) and is also exposed as MCP tools
(`api/mcp.php`) so AI agents can create or validate maps.

## Model

`map_ai` in `api/config.php`:

```php
'map_ai' => [
    'url' => 'https://opencode.ai/inference/go/openai/v1/chat/completions',
    'key' => '<OpenCode Go key>',
    'model' => 'glm-5.3-flash',
    'timeout' => 60,
    'attempts' => 2,
],
'mcp' => ['token' => '<random bearer token>'],
```

For GLM models the request adds `thinking: {type: "disabled"}`: GLM-5.3-Flash is a reasoning model
and otherwise spends the whole token budget on hidden reasoning and returns empty content. With
thinking disabled a map takes ~2-5 seconds. Free Zen models (`glm-5.3-flash-free`) are rejected
by the provider (`Model is unavailable` / `FreeUsageLimitError` for non-OpenCode clients), so
`glm-5.3-flash` through OpenCode Go (included in the Go plan, `cost: 0` per call in our tests) is
used. Leaving `key` empty makes the API use the procedural fallback generator only.

## Prompt design

System prompt (`survival_map_spec()`):

- 13x13 grid, legend: `.` empty, `B` brick (destructible → counts as passable for reachability),
  `S` steel, `W` water, `T` bush, `I` ice, `E` eagle.
- Fixed cells: row 12 = `....BBEBB....`, row 11 = `....BBBBB....`, enemy spawns `(0,0) (0,6) (0,12)`
  empty; player spawn `(12,9)`, ally spawn `(12,3)` are empty via row 12.
- Reachability: steel/water/eagle never enclose a pocket — flood fill from each of the three enemy
  spawns and the player spawn through non-`S/W/E` tiles must visit every non-`S/W/E` tile.
  Open-area rule: flood fill through only `. T I` from each of the five spawns must reach at least
  20 tiles (no spawn boxed in by bricks).
- Count limits: bricks 18-62, steel 2-16, water 0-10, ice 0-14, bush 0-14.
- Includes one valid example map and the exact output shape `{"rows":[...]}` with a reminder not
  to copy the example.
- The user prompt adds a randomly chosen theme (12 themes), a random seed and a difficulty 1-10
  and repeats the checking instructions.

## Validation and repair pipeline

1. `survival_extract_rows()` takes the JSON object (also accepting code fences/extra text).
2. `survival_repair_map()` fixes minor violations without breaking reachability:
   - restores rows 11/12, empties enemy spawn cells, moves stray `E` out;
   - trims over-limit `T/I/W/S/B` down to the maximum by turning excess tiles into `.`
     (removal cannot disconnect anything);
   - adds missing minimum steel (2) and bricks (18) only on cells where the structural checks
     still pass (reachability + open areas).
3. `validate_survival_map()` runs all rules strictly; if errors remain the model is called again
   with the exact error list as feedback (up to `attempts`, default 2).
4. If the AI is unreachable or still invalid, `generate_survival_map_fallback()` builds a random
   valid map locally (tested: 40 maps in ~77 ms, all unique and valid), so Survival always starts.

Response: `{"ok":true,"rows":[...],"meta":{"source":"ai"|"fallback","model":"glm-5.3-flash",
"theme":"...","seed":123456,"difficulty":1,"attempts":1,"stats":{...}}}`.

The web client (`web/js/survival.js`) validates the response with the same rules
(`web/js/mapgen.js`) and falls back to its own local generator when the API is unreachable, so the
APK also works offline. It prefetches the next stage's map while the current stage is running
(`needmap` event on stage clear; the game waits in `stageclear` until the map arrives).

## MCP endpoint

URL: `<api-base>/mcp.php` (e.g. `https://<host>/battlecity/api/mcp.php`).

Auth: `Authorization: Bearer <mcp.token>` (or `X-Mcp-Token`, or `?token=`).

Transport: stateless Streamable HTTP, JSON-RPC 2.0 POST (`initialize`,
`notifications/initialized` → 202, `ping`, `tools/list`, `tools/call`). `GET` returns server info.

Tools:

| Tool | Arguments | Returns |
| --- | --- | --- |
| `create_survival_map` | `{theme?: string, difficulty?: 1..10}` | `{rows, meta}` |
| `validate_survival_map` | `{rows: string[13]}` | `{valid, errors[], stats}` (`isError: true` when invalid) |
| `get_map_prompt` | `{}` | `{system_prompt, specification, user_prompt_example, themes, output_format}` |

Example:

```bash
curl -s https://<host>/battlecity/api/mcp.php \
  -H "Authorization: Bearer <mcp.token>" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"create_survival_map","arguments":{"theme":"river crossing","difficulty":2}}}'
```

CORS is open (`Access-Control-Allow-Origin: *`) so browser-based MCP clients can call it.
