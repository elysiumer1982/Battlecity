<?php
declare(strict_types=1);

// Stateless MCP (Streamable HTTP, JSON-RPC 2.0) endpoint exposing the BattleCity map
// generators (survival and map-editor/custom maps) to AI agents. Auth: Authorization: Bearer
// <mcp.token> (or ?token= / X-Mcp-Token). Tools: create_survival_map, validate_survival_map,
// get_map_prompt, create_editor_map, validate_editor_map, get_editor_map_prompt.

require_once __DIR__ . '/src/Db.php';
require_once __DIR__ . '/src/Monitor.php';
require_once __DIR__ . '/src/Maps.php';
require_once __DIR__ . '/src/EditorMaps.php';

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Authorization, Content-Type, X-Mcp-Token');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

function mcp_config_token(): string
{
    try {
        $cfg = app_config();
        return trim((string)($cfg['mcp']['token'] ?? ''));
    } catch (Throwable $e) {
        return '';
    }
}

function mcp_auth_ok(string $expected): bool
{
    if ($expected === '') return false;
    $header = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? '');
    $bearer = '';
    if (preg_match('/^Bearer\s+(\S+)$/i', $header, $m)) $bearer = $m[1];
    if ($bearer === '') $bearer = (string)($_SERVER['HTTP_X_MCP_TOKEN'] ?? '');
    if ($bearer === '') $bearer = (string)($_GET['token'] ?? '');
    return $bearer !== '' && hash_equals($expected, $bearer);
}

function mcp_json(int $status, array $body): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function mcp_error($id, int $code, string $message): void
{
    mcp_json(200, ['jsonrpc' => '2.0', 'id' => $id, 'error' => ['code' => $code, 'message' => $message]]);
}

function mcp_tools(): array
{
    return [
        [
            'name' => 'create_survival_map',
            'description' => 'Generate a new, validated 17x13 Battle City survival map with the configured AI providers (Gemini, OpenRouter GLM, Groq, Cerebras, optional custom; failover in order) and return {rows, meta}. Invalid model output is retried/corrected and finally replaced by a procedural fallback.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => [
                    'theme' => ['type' => 'string', 'description' => 'Optional theme hint, e.g. "river crossing", "frozen lake", "steel bunkers".'],
                    'difficulty' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 10, 'description' => 'Optional difficulty hint (default 1).'],
                ],
                'additionalProperties' => false,
            ],
        ],
        [
            'name' => 'validate_survival_map',
            'description' => 'Validate a candidate 17x13 survival map: allowed tiles, fixed base rows, spawn cells, tile counts, full reachability from every spawn and open area around spawns.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => [
                    'rows' => [
                        'type' => 'array',
                        'items' => ['type' => 'string'],
                        'minItems' => 17,
                        'maxItems' => 17,
                        'description' => '17 row strings of 13 characters each. Legend: . empty, B brick, S steel, W water, T bush, I ice, E eagle.',
                    ],
                ],
                'required' => ['rows'],
                'additionalProperties' => false,
            ],
        ],
        [
            'name' => 'get_map_prompt',
            'description' => 'Return the system/user prompt specification, theme list and output format used to ask the LLM for survival maps.',
            'inputSchema' => ['type' => 'object', 'properties' => [], 'additionalProperties' => false],
        ],
        [
            'name' => 'create_editor_map',
            'description' => 'Generate a new, validated 17x13 custom map AND gameplay settings for the BattleCity map editor from a free-form description using the configured map_ai providers: returns {title, rows, enemyCounts, bonusRates, bonusLifetime, bonusSpawns, meta}. Description settings (enemy count/types, bonus rates/lifetime/spawn places) are validated by the same rules as uploads; invalid model output is repaired, retried, then replaced by a validated local fallback. Generation never saves/uploads the map.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => [
                    'description' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 500, 'description' => 'Free-form description of the desired map (theme, terrain, shape, landmarks), 1-500 characters.'],
                ],
                'required' => ['description'],
                'additionalProperties' => false,
            ],
        ],
        [
            'name' => 'validate_editor_map',
            'description' => 'Validate a candidate 17x13 custom/editor map: allowed tiles, one eagle at row 16 col 6, empty enemy/ally/player spawn cells, every non-S/E tile reachable from all five spawns (water counts as passable via Frost), and eagle not completely sealed by steel.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => [
                    'rows' => [
                        'type' => 'array',
                        'items' => ['type' => 'string'],
                        'minItems' => 17,
                        'maxItems' => 17,
                        'description' => '17 row strings of 13 characters each. Legend: . empty, B brick, S steel, W water, T bush, I ice, E eagle.',
                    ],
                ],
                'required' => ['rows'],
                'additionalProperties' => false,
            ],
        ],
        [
            'name' => 'get_editor_map_prompt',
            'description' => 'Return the system/user prompt specification, long-term rules, example and output format used to ask the LLM for map-editor custom maps.',
            'inputSchema' => ['type' => 'object', 'properties' => [], 'additionalProperties' => false],
        ],
    ];
}

function mcp_tool_result($id, array $payload, bool $isError = false): void
{
    mcp_json(200, [
        'jsonrpc' => '2.0',
        'id' => $id,
        'result' => [
            'content' => [['type' => 'text', 'text' => json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)]],
            'structuredContent' => $payload,
            'isError' => $isError,
        ],
    ]);
}

$token = mcp_config_token();

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
    header('Content-Type: application/json; charset=utf-8');
    $info = [
        'name' => 'battlecity-map-mcp',
        'version' => '1.1.0',
        'description' => 'BattleCity map generator MCP endpoint (survival and map-editor custom maps; Streamable HTTP, JSON-RPC 2.0).',
        'endpoint' => (isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off' ? 'https' : 'http')
            . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost')
            . (parse_url((string)($_SERVER['REQUEST_URI'] ?? '/api/mcp.php'), PHP_URL_PATH) ?: '/api/mcp.php'),
        'auth' => 'Authorization: Bearer <token>',
        'tools' => array_column(mcp_tools(), 'name'),
    ];
    echo json_encode($info, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

if (!mcp_auth_ok($token)) {
    mcp_json(401, ['error' => 'unauthorized']);
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    mcp_json(405, ['error' => 'method not allowed']);
}

$raw = file_get_contents('php://input');
$request = json_decode((string)$raw, true);
if (!is_array($request)) {
    mcp_error(null, -32700, 'Parse error');
}
$id = $request['id'] ?? null;
$method = (string)($request['method'] ?? '');
$params = is_array($request['params'] ?? null) ? $request['params'] : [];

if ($method === 'notifications/initialized' || $method === 'notifications/cancelled') {
    http_response_code(202);
    exit;
}

switch ($method) {
    case 'initialize':
        $protocol = is_string($params['protocolVersion'] ?? null) ? $params['protocolVersion'] : '2025-03-26';
        mcp_json(200, [
            'jsonrpc' => '2.0',
            'id' => $id,
            'result' => [
                'protocolVersion' => $protocol,
                'capabilities' => ['tools' => ['listChanged' => false]],
                'serverInfo' => ['name' => 'battlecity-map-mcp', 'version' => '1.1.0'],
            ],
        ]);
        break;

    case 'ping':
        mcp_json(200, ['jsonrpc' => '2.0', 'id' => $id, 'result' => (object)[]]);
        break;

    case 'tools/list':
        mcp_json(200, ['jsonrpc' => '2.0', 'id' => $id, 'result' => ['tools' => mcp_tools()]]);
        break;

    case 'tools/call':
        $name = (string)($params['name'] ?? '');
        $args = is_array($params['arguments'] ?? null) ? $params['arguments'] : [];
        $toolStarted = microtime(true);
        $payload = null;
        $isError = false;
        try {
            if ($name === 'get_map_prompt') {
                $payload = [
                    'system_prompt' => survival_map_system_prompt(),
                    'specification' => survival_map_spec(),
                    'user_prompt_example' => survival_user_prompt('river crossing with narrow bridges', 424242, 1),
                    'themes' => MAP_THEMES,
                    'output_format' => '{"rows":["...13 chars...", ... 17 rows]}',
                ];
            } elseif ($name === 'validate_survival_map') {
                $rows = $args['rows'] ?? null;
                $result = validate_survival_map($rows);
                $payload = $result;
                $isError = !$result['valid'];
            } elseif ($name === 'create_survival_map') {
                $theme = isset($args['theme']) && is_string($args['theme']) ? trim($args['theme']) : null;
                $difficulty = isset($args['difficulty']) && is_int($args['difficulty']) ? $args['difficulty'] : 1;
                $payload = generate_survival_map($theme, $difficulty, ['transport' => 'mcp']);
            } elseif ($name === 'get_editor_map_prompt') {
                $payload = [
                    'system_prompt' => editor_map_system_prompt(),
                    'specification' => editor_map_spec(),
                    'long_term_rules' => editor_map_long_term_rules(),
                    'user_prompt_example' => editor_map_user_prompt('frozen lake with narrow bridges, a central steel bunker and lots of fast enemies', 424242),
                    'example' => array_merge(
                        ['title' => 'Twin canals with steel bunkers', 'rows' => editor_map_example_rows()],
                        editor_map_example_settings()
                    ),
                    'output_format' => '{"title":"...1-40 chars...","rows":["...13 chars...", ... 17 rows],"enemyCounts":{"basic":14,"fast":4,"armor":2,"armata":0},"bonusRates":{"star":12,"helmet":3,"clock":3,"grenade":3,"shovel":3,"life":3,"frost":3,"melt":3},"bonusLifetime":24,"bonusSpawns":[[row,col],...]}',
                ];
            } elseif ($name === 'validate_editor_map') {
                $rows = $args['rows'] ?? null;
                $result = custom_map_validate($rows);
                $payload = $result;
                $isError = !$result['valid'];
            } elseif ($name === 'create_editor_map') {
                $desc = editor_map_parse_description($args['description'] ?? null);
                if (!$desc['valid']) {
                    $payload = ['error' => (string)$desc['error']];
                    $isError = true;
                } else {
                    $result = generate_editor_map($desc['description'], ['transport' => 'mcp']);
                    $payload = [
                        'title' => $result['title'],
                        'rows' => $result['rows'],
                        'enemyCounts' => $result['enemyCounts'],
                        'bonusRates' => $result['bonusRates'],
                        'bonusLifetime' => $result['bonusLifetime'],
                        'bonusSpawns' => $result['bonusSpawns'],
                        'meta' => $result['meta'],
                    ];
                }
            } else {
                $payload = ['error' => "unknown tool: $name"];
                $isError = true;
            }
        } catch (Throwable $e) {
            $payload = ['error' => $e->getMessage()];
            $isError = true;
        }
        try {
            monitor_record_tool_call(
                $name !== '' ? $name : 'unknown',
                !$isError,
                max(0, (int)round((microtime(true) - $toolStarted) * 1000)),
                $isError ? (string)($payload['error'] ?? 'tool error') : null,
                'mcp'
            );
        } catch (Throwable $e) {
            error_log('battlecity monitor tool_call: ' . $e->getMessage());
        }
        mcp_tool_result($id, $payload, $isError);
        break;

    default:
        mcp_error($id, -32601, 'Method not found: ' . $method);
}
