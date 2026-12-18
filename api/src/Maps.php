<?php
declare(strict_types=1);

require_once __DIR__ . '/Monitor.php';

// Survival map generator: asks an OpenAI-compatible LLM (GLM by default) for a 17x13
// Battle City map, validates it strictly and falls back to a local procedural map if
// the model is unreachable or keeps returning invalid layouts.

const MAP_COLS = 13;
const MAP_ROWS = 17;
const MAP_BASE_ROW_15 = '....BBBBB....';
const MAP_BASE_ROW_16 = '....BBEBB....';
const MAP_ALLY_SPAWN = [16, 3];
const MAP_PLAYER_SPAWN = [16, 9];
const MAP_ENEMY_SPAWNS = [[0, 0], [0, 6], [0, 12]];
const MAP_ALLOWED = '.BSWTIE';
const MAP_THEMES = [
    'river crossing with narrow bridges',
    'steel bunkers and fortified corridors',
    'open arena with scattered islands',
    'frozen lake with slippery diagonals',
    'forest trails and hidden ambush pockets',
    'brick labyrinth with several loops',
    'crossroads with four open lanes',
    'broken ruins with asymmetric chambers',
    'canal grid with steel crossings',
    'maze of short brick walls and clear avenues',
    'desert of steel plates and brick clusters',
    'twin courtyards split by water and bushes',
];

function survival_map_spec(): string
{
    return <<<'TXT'
You design maps for a Battle City style tank game on a 17x13 grid. Rows are 0..16 top to bottom and columns are 0..12 left to right. A map is exactly 17 strings of exactly 13 characters.

Tile legend (only these characters are allowed):
. = empty ground (tank can drive)
B = brick wall (blocks tanks and bullets, but tanks can destroy it by shooting, so it does NOT permanently block an area)
S = steel wall (blocks tanks and bullets permanently, except the level-4 red Star shell; treat as a permanent wall for reachability)
W = water (blocks tanks normally, but the Frost bonus turns all water tiles into walkable ice, so treat W as PASSABLE for reachability rules)
T = bush/forest (tank can drive through, hides tanks)
I = ice (tank can drive, makes tanks slide)
E = eagle base (exactly one, fixed)

FIXED cells that must match exactly:
- Row 16 must be exactly: ....BBEBB....
- Row 15 must be exactly: ....BBBBB....
- Row 0, columns 0, 6 and 12 (enemy spawns) must be '.' (empty).
- Player spawn is row 16 column 9 ('.') and AI ally spawn is row 16 column 3 ('.') - both are already '.' from the fixed row 16.

REACHABILITY rules (must all hold, checked strictly after generation):
1. Treat only S and E as permanent walls (water W is passable because Frost can freeze it into ice; bricks B are destructible). From EACH enemy spawn (row 0 col 0, row 0 col 6, row 0 col 12) AND from the player spawn (row 16 col 9), moving up/down/left/right without diagonals through any tile that is not S/E must visit EVERY non-S/E tile of the grid. In other words, steel and the eagle must never enclose an unreachable pocket, and no area may be separated by S/E walls.
2. Treat B, S and E as walls (only ., T, I and W are passable; water becomes ice with Frost). From each of the five spawns (row 0 cols 0/6/12, row 16 cols 3 and 9) at least 20 tiles must be reachable without shooting through any brick. No tank may be boxed in by bricks or steel at spawn.

COUNT limits (whole grid):
- Bricks B: 18 to 62 tiles
- Steel S: 2 to 16 tiles
- Water W: 0 to 10 tiles
- Ice I: 0 to 14 tiles
- Bush T: 0 to 14 tiles
- Do not make an empty/repetitive map; use several terrain types and interesting shapes.

OUTPUT: return ONLY one JSON object, no markdown, no comments, with the shape:
{"rows":["row0","row1",...,"row16"]}
Each row string must be exactly 13 characters. Verify every rule silently before answering.

A valid EXAMPLE layout (counts: 21 bricks, 6 steel, 0 water, 0 ice, 4 bushes; every spawn is open and all areas are reachable). Do NOT copy it; use it only to see the structure and make a clearly different map for the requested theme:
{"rows":[".............","..BBB...BBB..",".............","..S.......S..",".............","...T.....T...","..BB.....BB..",".............","..S.......S..",".............","....B...B....",".............","..T.......T..",".............","...S.....S...","....BBBBB....","....BBEBB...."]}

Extra clarity for the counts: count every row from 0 to 16 and count characters 0..12 in each row. Keep steel <= 16 so steel cannot split the board into disconnected rooms; never let steel form a closed loop or cut a spawn off from the rest of the map. Water (0 to 10) is counted as passable for reachability because Frost turns it into ice. Keep several wide open lanes from the top row to row 14.
TXT;
}

function survival_user_prompt(string $theme, int $seed, int $difficulty): string
{
    $difficulty = max(1, min(10, $difficulty));
    return "Create a NEW Battle City survival map.\n"
        . "Theme hint: {$theme}.\n"
        . "Random seed: {$seed}. Difficulty level: {$difficulty}/10 (higher means a bit denser, keep it fair).\n"
        . "Make the layout clearly different from classic campaign maps: use your own structure, landmarks and terrain mix.\n"
        . "Before answering, check: fixed rows 15 and 16, empty enemy spawns at row 0 columns 0/6/12, all non-S/E tiles reachable from every spawn (water W counts as passable), every spawn has at least 20 tiles reachable through only ., T, I and W, and the tile count limits.\n"
        . 'Respond with JSON only: {"rows":[...]}';
}

function survival_map_system_prompt(): string
{
    return "You are a careful level designer for a grid-based tank game. Follow the specification exactly and answer with JSON only.\n\n"
        . survival_map_spec();
}

/**
 * Validates a candidate survival map.
 * @param mixed $rows
 * @return array{valid:bool,errors:string[],stats:array<string,int>}
 */
function validate_survival_map($rows): array
{
    $errors = [];
    $stats = ['bricks' => 0, 'steel' => 0, 'water' => 0, 'ice' => 0, 'bush' => 0, 'empty' => 0, 'non_hard' => 0];
    if (!is_array($rows) || count($rows) !== MAP_ROWS) {
        return ['valid' => false, 'errors' => ['map must be an array of 17 row strings'], 'stats' => $stats];
    }
    $grid = [];
    foreach (array_values($rows) as $r => $row) {
        if (!is_string($row) || strlen($row) !== MAP_COLS) {
            $errors[] = "row $r must be a 13-character string";
            continue;
        }
        $chars = str_split($row);
        foreach ($chars as $c => $ch) {
            if (strpos(MAP_ALLOWED, $ch) === false) {
                $errors[] = "row $r col $c has invalid character '$ch'";
            }
        }
        $grid[$r] = $chars;
    }
    if (count($grid) !== MAP_ROWS || $errors) {
        return ['valid' => false, 'errors' => array_slice($errors, 0, 12), 'stats' => $stats];
    }
    $baseTopRow = MAP_ROWS - 2;
    $baseBottomRow = MAP_ROWS - 1;
    if (implode('', $grid[$baseTopRow]) !== MAP_BASE_ROW_15) {
        $errors[] = "row $baseTopRow must be exactly " . MAP_BASE_ROW_15;
    }
    if (implode('', $grid[$baseBottomRow]) !== MAP_BASE_ROW_16) {
        $errors[] = "row $baseBottomRow must be exactly " . MAP_BASE_ROW_16;
    }
    $eagleCount = 0;
    foreach ($grid as $r => $chars) {
        foreach ($chars as $c => $ch) {
            if ($ch === 'E') {
                $eagleCount++;
                if ($r !== $baseBottomRow || $c !== 6) {
                    $errors[] = "eagle E may only be at row $baseBottomRow col 6 (found row $r col $c)";
                }
            }
            if ($ch === 'B') $stats['bricks']++;
            elseif ($ch === 'S') $stats['steel']++;
            elseif ($ch === 'W') $stats['water']++;
            elseif ($ch === 'I') $stats['ice']++;
            elseif ($ch === 'T') $stats['bush']++;
            elseif ($ch === '.') $stats['empty']++;
        }
    }
    if ($eagleCount !== 1) {
        $errors[] = 'exactly one eagle E is required';
    }
    foreach (array_merge(MAP_ENEMY_SPAWNS, [MAP_PLAYER_SPAWN, MAP_ALLY_SPAWN]) as [$r, $c]) {
        if ($grid[$r][$c] !== '.') {
            $errors[] = "spawn row $r col $c must be '.'";
        }
    }
    if ($stats['bricks'] < 18 || $stats['bricks'] > 62) $errors[] = "bricks count {$stats['bricks']} outside 18-62";
    if ($stats['steel'] < 2 || $stats['steel'] > 16) $errors[] = "steel count {$stats['steel']} outside 2-16";
    if ($stats['water'] < 0 || $stats['water'] > 10) $errors[] = "water count {$stats['water']} outside 0-10";
    if ($stats['ice'] < 0 || $stats['ice'] > 14) $errors[] = "ice count {$stats['ice']} outside 0-14";
    if ($stats['bush'] < 0 || $stats['bush'] > 14) $errors[] = "bush count {$stats['bush']} outside 0-14";

    // Water counts as passable for reachability because the Frost bonus freezes all water
    // into walkable ice; only steel and the eagle permanently divide the map.
    $nonHard = 0;
    for ($r = 0; $r < MAP_ROWS; $r++) {
        for ($c = 0; $c < MAP_COLS; $c++) {
            if (!in_array($grid[$r][$c], ['S', 'E'], true)) {
                $nonHard++;
            }
        }
    }
    $stats['non_hard'] = $nonHard;

    $flood = static function (int $startR, int $startC, bool $hardOnly) use ($grid): int {
        $blocked = $hardOnly ? ['S', 'E'] : ['B', 'S', 'E'];
        $seen = array_fill(0, MAP_ROWS * MAP_COLS, false);
        $stack = [[$startR, $startC]];
        $seen[$startR * MAP_COLS + $startC] = true;
        $count = 0;
        while ($stack) {
            [$r, $c] = array_pop($stack);
            $count++;
            foreach ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [$dr, $dc]) {
                $nr = $r + $dr;
                $nc = $c + $dc;
                if ($nr < 0 || $nc < 0 || $nr >= MAP_ROWS || $nc >= MAP_COLS) continue;
                $idx = $nr * MAP_COLS + $nc;
                if ($seen[$idx]) continue;
                if (in_array($grid[$nr][$nc], $blocked, true)) continue;
                $seen[$idx] = true;
                $stack[] = [$nr, $nc];
            }
        }
        return $count;
    };

    $hardSpawns = array_merge(MAP_ENEMY_SPAWNS, [MAP_PLAYER_SPAWN]);
    foreach ($hardSpawns as [$r, $c]) {
        if ($grid[$r][$c] === 'S' || $grid[$r][$c] === 'E') continue;
        $reached = $flood($r, $c, true);
        if ($reached !== $nonHard) {
            $errors[] = "from spawn row $r col $c only $reached of $nonHard non-S/E tiles are reachable (walled off area)";
        }
    }
    $openSpawns = array_merge(MAP_ENEMY_SPAWNS, [MAP_PLAYER_SPAWN, MAP_ALLY_SPAWN]);
    foreach ($openSpawns as [$r, $c]) {
        if ($grid[$r][$c] !== '.') continue;
        $openArea = $flood($r, $c, false);
        if ($openArea < 20) {
            $errors[] = "spawn row $r col $c has only $openArea tiles reachable without shooting bricks (needs 20)";
        }
    }

    return ['valid' => !$errors, 'errors' => $errors, 'stats' => $stats];
}

function survival_extract_rows(string $content): ?array
{
    $text = trim($content);
    if ($text === '') return null;
    if (preg_match('/```(?:json)?\s*(.*?)```/is', $text, $m)) {
        $text = trim($m[1]);
    }
    $start = strpos($text, '{');
    $end = strrpos($text, '}');
    if ($start === false || $end === false || $end <= $start) return null;
    $data = json_decode(substr($text, $start, $end - $start + 1), true);
    if (!is_array($data)) return null;
    if (isset($data['rows']) && is_array($data['rows'])) return array_values($data['rows']);
    if (array_is_list($data) && count($data) === MAP_ROWS) return array_values($data);
    return null;
}

/**
 * Normalizes the map_ai configuration into an ordered list of usable providers.
 * Supports the new list form:
 *   'map_ai' => ['providers' => [['name'=>'gemini','url'=>...,'key'=>...,'model'=>...], ...]]
 * and the legacy single-provider form ('url'/'key'/'model' directly under map_ai).
 * Entries with an empty url/key/model are skipped, so a config can list free providers
 * with empty keys and add them later without touching code.
 */
function survival_ai_providers(): array
{
    $cfg = app_config();
    $ai = is_array($cfg['map_ai'] ?? null) ? $cfg['map_ai'] : [];
    $raw = [];
    if (isset($ai['providers']) && is_array($ai['providers'])) {
        $raw = array_values($ai['providers']);
    }
    if (isset($ai['url']) || isset($ai['key']) || isset($ai['model'])) {
        $raw[] = [
            'name' => $ai['name'] ?? 'custom',
            'url' => $ai['url'] ?? '',
            'key' => $ai['key'] ?? '',
            'model' => $ai['model'] ?? '',
            'timeout' => $ai['timeout'] ?? 60,
            'attempts' => $ai['attempts'] ?? 2,
            'max_tokens' => 1400,
        ];
    }
    $out = [];
    foreach ($raw as $i => $p) {
        if (!is_array($p)) continue;
        $url = trim((string)($p['url'] ?? ''));
        $key = trim((string)($p['key'] ?? ''));
        $model = trim((string)($p['model'] ?? ''));
        if ($url === '' || $key === '' || $model === '') continue;
        $name = trim((string)($p['name'] ?? ''));
        if ($name === '') $name = 'provider' . ($i + 1);
        $out[] = [
            'name' => $name,
            'url' => $url,
            'key' => $key,
            'model' => $model,
            'timeout' => max(10, min(120, (int)($p['timeout'] ?? 45))),
            'attempts' => max(1, min(3, (int)($p['attempts'] ?? 2))),
            'temperature' => (float)($p['temperature'] ?? 0.9),
            'max_tokens' => max(200, min(4000, (int)($p['max_tokens'] ?? 1500))),
            'max_tokens_field' => (string)($p['max_tokens_field'] ?? 'max_tokens'),
            'disable_thinking' => !empty($p['disable_thinking'])
                || (stripos($url, 'opencode.ai') !== false && stripos($model, 'glm') !== false),
            'body' => is_array($p['body'] ?? null) ? $p['body'] : [],
            'headers' => is_array($p['headers'] ?? null) ? $p['headers'] : [],
        ];
    }
    return $out;
}

function survival_call_ai(array $messages, array $ai, array $context = []): array
{
    if ($ai['url'] === '' || $ai['key'] === '' || $ai['model'] === '') {
        throw new RuntimeException('map_ai provider is not configured');
    }
    if (!function_exists('curl_init')) {
        throw new RuntimeException('curl extension is missing');
    }
    $startedAt = microtime(true);
    $requestGroup = (string)($context['request_group'] ?? '');
    $transport = (string)($context['transport'] ?? 'api');
    $attemptNo = max(1, (int)($context['attempt_no'] ?? 1));
    $providerAttempt = max(1, (int)($context['provider_attempt'] ?? 1));
    $isRetry = !empty($context['is_retry']);
    $baseRecord = [
        'request_group' => $requestGroup,
        'transport' => $transport,
        'provider' => (string)($ai['name'] ?? ''),
        'model' => (string)($ai['model'] ?? ''),
        'attempt_no' => $attemptNo,
        'provider_attempt' => $providerAttempt,
        'is_retry' => $isRetry,
    ];
    $payloadData = [
        'model' => $ai['model'],
        'messages' => $messages,
        'temperature' => $ai['temperature'],
        $ai['max_tokens_field'] => $ai['max_tokens'],
        'stream' => false,
    ];
    // GLM-5.3-Flash is a reasoning model: without this it spends the whole token budget on
    // hidden reasoning and returns empty content. Only providers flagged for it get the field.
    if (!empty($ai['disable_thinking'])) {
        $payloadData['thinking'] = ['type' => 'disabled'];
    }
    foreach ($ai['body'] as $k => $v) {
        $payloadData[$k] = $v;
    }
    $payload = json_encode($payloadData, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $headers = [
        'Authorization: Bearer ' . $ai['key'],
        'Content-Type: application/json',
        'User-Agent: BattleCity-MapAI/1.0',
    ];
    if (stripos($ai['url'], 'opencode.ai') !== false) {
        $headers[] = 'x-opencode-session: battlecity-map-' . bin2hex(random_bytes(8));
    }
    foreach ($ai['headers'] as $k => $v) {
        $headers[] = $k . ': ' . $v;
    }
    $ch = curl_init($ai['url']);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $payload,
        CURLOPT_TIMEOUT => $ai['timeout'],
        CURLOPT_CONNECTTIMEOUT => 15,
        CURLOPT_HTTPHEADER => $headers,
    ]);
    $raw = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $errno = curl_errno($ch);
    $err = curl_error($ch);
    curl_close($ch);
    $durationMs = max(0, (int)round((microtime(true) - $startedAt) * 1000));
    if ($raw === false || $status < 200 || $status >= 300) {
        $errorType = $raw === false
            ? ($errno === CURLE_OPERATION_TIMEDOUT ? 'timeout' : 'curl')
            : 'http';
        $errorMessage = "{$ai['name']} HTTP $status" . ($err !== '' ? " ($err)" : '') . ': ' . substr((string)$raw, 0, 300);
        monitor_record_model_request($baseRecord + [
            'status' => 'error',
            'error_type' => $errorType,
            'error_message' => $errorMessage,
            'http_status' => $status > 0 ? $status : null,
            'duration_ms' => $durationMs,
        ]);
        throw new RuntimeException($errorMessage);
    }
    $json = json_decode((string)$raw, true);
    $content = $json['choices'][0]['message']['content'] ?? null;
    $usage = is_array($json['usage'] ?? null) ? $json['usage'] : [];
    $promptTokens = max(0, (int)($usage['prompt_tokens'] ?? 0));
    $completionTokens = max(0, (int)($usage['completion_tokens'] ?? 0));
    $totalTokens = max(0, (int)($usage['total_tokens'] ?? ($promptTokens + $completionTokens)));
    $reasoningTokens = max(0, (int)($usage['completion_tokens_details']['reasoning_tokens'] ?? 0));
    $finishReason = isset($json['choices'][0]['finish_reason']) && is_string($json['choices'][0]['finish_reason'])
        ? $json['choices'][0]['finish_reason']
        : null;
    if (!is_string($content) || trim($content) === '') {
        $errorMessage = "{$ai['name']} returned an empty response";
        monitor_record_model_request($baseRecord + [
            'status' => 'error',
            'error_type' => 'empty_response',
            'error_message' => $errorMessage,
            'http_status' => $status,
            'duration_ms' => $durationMs,
            'prompt_tokens' => $promptTokens,
            'completion_tokens' => $completionTokens,
            'total_tokens' => $totalTokens,
            'reasoning_tokens' => $reasoningTokens,
            'finish_reason' => $finishReason,
        ]);
        throw new RuntimeException($errorMessage);
    }
    monitor_record_model_request($baseRecord + [
        'status' => 'ok',
        'http_status' => $status,
        'duration_ms' => $durationMs,
        'prompt_tokens' => $promptTokens,
        'completion_tokens' => $completionTokens,
        'total_tokens' => $totalTokens,
        'reasoning_tokens' => $reasoningTokens,
        'finish_reason' => $finishReason,
    ]);
    return [
        'content' => $content,
        'usage' => $usage,
        'duration_ms' => $durationMs,
        'http_status' => $status,
        'finish_reason' => $finishReason,
    ];
}

function survival_theme_weights(string $theme): array
{
    $t = strtolower($theme);
    $weights = ['B' => 26, 'S' => 4, 'W' => 2, 'I' => 0, 'T' => 2];
    if (strpos($t, 'ice') !== false || strpos($t, 'frozen') !== false || strpos($t, 'snow') !== false) {
        $weights['I'] = 9; $weights['B'] = 20; $weights['W'] = 1;
    } elseif (strpos($t, 'water') !== false || strpos($t, 'river') !== false || strpos($t, 'canal') !== false || strpos($t, 'lake') !== false) {
        $weights['W'] = 7; $weights['I'] = 1; $weights['B'] = 20;
    } elseif (strpos($t, 'steel') !== false || strpos($t, 'fort') !== false || strpos($t, 'bunker') !== false) {
        $weights['S'] = 9; $weights['B'] = 22;
    } elseif (strpos($t, 'forest') !== false || strpos($t, 'bush') !== false || strpos($t, 'jungle') !== false) {
        $weights['T'] = 9; $weights['I'] = 1; $weights['B'] = 20;
    } elseif (strpos($t, 'brick') !== false || strpos($t, 'labyrinth') !== false || strpos($t, 'maze') !== false || strpos($t, 'ruin') !== false) {
        $weights['B'] = 35; $weights['S'] = 3;
    }
    return $weights;
}

/**
 * Procedural fallback used when the AI is unavailable or returns invalid maps.
 * @return array{rows:string[],meta:array<string,mixed>}
 */
function generate_survival_map_fallback(?string $theme = null, int $difficulty = 1): array
{
    $theme = $theme ?: MAP_THEMES[random_int(0, count(MAP_THEMES) - 1)];
    $weights = survival_theme_weights($theme);
    $protected = [];
    $freeRowLimit = MAP_ROWS - 2;
    foreach (MAP_ENEMY_SPAWNS as [$r, $c]) $protected[$r * MAP_COLS + $c] = true;
    // Keep the cells around enemy spawns and the side lanes near the base openable.
    foreach (MAP_ENEMY_SPAWNS as [$r, $c]) {
        foreach ([[0, 1], [0, -1], [1, 0]] as [$dr, $dc]) {
            $nr = $r + $dr; $nc = $c + $dc;
            if ($nr >= 0 && $nr < $freeRowLimit && $nc >= 0 && $nc < MAP_COLS) $protected[$nr * MAP_COLS + $nc] = true;
        }
    }
    $last = MAP_ROWS - 1;
    $prev = MAP_ROWS - 2;
    foreach ([$last * MAP_COLS + 3, $last * MAP_COLS + 9, $prev * MAP_COLS + 3, $prev * MAP_COLS + 9] as $idx) $protected[$idx] = true;

    for ($attempt = 0; $attempt < 300; $attempt++) {
        $grid = array_fill(0, MAP_ROWS, array_fill(0, MAP_COLS, '.'));
        $grid[$prev] = str_split(MAP_BASE_ROW_15);
        $grid[$last] = str_split(MAP_BASE_ROW_16);
        $scale = 0.75 + ($difficulty - 1) * 0.05;
        $targets = [
            'B' => random_int(28, 52),
            'S' => max(2, min(14, (int)round($weights['S'] * (0.6 + mt_rand() / mt_getrandmax() * 0.9) * $scale))),
            'W' => max(0, (int)round($weights['W'] * (0.5 + mt_rand() / mt_getrandmax() * 1.0))),
            'I' => max(0, (int)round($weights['I'] * (0.6 + mt_rand() / mt_getrandmax() * 0.8))),
            'T' => max(0, (int)round($weights['T'] * (0.5 + mt_rand() / mt_getrandmax() * 1.0))),
        ];
        $targets['B'] = max(18, min(62, (int)round($targets['B'] * $scale)));
        $targets['S'] = max(2, min(16, $targets['S']));
        $targets['W'] = max(0, min(10, $targets['W']));
        $targets['I'] = max(0, min(14, $targets['I']));
        $targets['T'] = max(0, min(14, $targets['T']));

        $free = [];
        for ($r = 0; $r < $freeRowLimit; $r++) {
            for ($c = 0; $c < MAP_COLS; $c++) {
                if (!isset($protected[$r * MAP_COLS + $c])) $free[] = [$r, $c];
            }
        }
        shuffle($free);
        $cursor = 0;
        $placed = ['B' => 0, 'S' => 0, 'W' => 0, 'I' => 0, 'T' => 0];
        // Lay bricks in small clusters and the rest as scattered terrain so layouts look varied.
        foreach (['S', 'W', 'I', 'T', 'B'] as $kind) {
            $need = $targets[$kind];
            $guard = 0;
            while ($placed[$kind] < $need && $cursor < count($free) && $guard < 400) {
                $guard++;
                [$r, $c] = $free[$cursor++ % count($free)];
                if ($grid[$r][$c] !== '.') continue;
                if ($kind === 'B' && $placed['B'] < $need && mt_rand(0, 99) < 55) {
                    $grid[$r][$c] = 'B';
                    $placed['B']++;
                    foreach ([[0, 1], [1, 0]] as [$dr, $dc]) {
                        $nr = $r + $dr; $nc = $c + $dc;
                        if ($nr < $freeRowLimit && $nc < MAP_COLS && $grid[$nr][$nc] === '.' && !isset($protected[$nr * MAP_COLS + $nc]) && $placed['B'] < $need && mt_rand(0, 99) < 45) {
                            $grid[$nr][$nc] = 'B';
                            $placed['B']++;
                        }
                    }
                } elseif ($kind !== 'B') {
                    $grid[$r][$c] = $kind;
                    $placed[$kind]++;
                }
            }
        }
        $rows = array_map(static fn(array $chars): string => implode('', $chars), $grid);
        $check = validate_survival_map($rows);
        if ($check['valid']) {
            return ['rows' => $rows, 'meta' => ['source' => 'fallback', 'model' => null, 'theme' => $theme, 'seed' => random_int(1000, 999999), 'attempts' => 1, 'stats' => $check['stats']]];
        }
    }
    // Last-resort fixed valid map in case even 300 attempts failed (should never happen).
    $rows = array_fill(0, MAP_ROWS, '.............');
    $rows[1] = '..BBB...BBB..';
    $rows[3] = '..S.......S..';
    $rows[5] = '...T.....T...';
    $rows[6] = '..BB.....BB..';
    $rows[8] = '..S.......S..';
    $rows[10] = '....B...B....';
    $rows[12] = '..T.......T..';
    $rows[14] = '...S.....S...';
    $rows[MAP_ROWS - 2] = MAP_BASE_ROW_15;
    $rows[MAP_ROWS - 1] = MAP_BASE_ROW_16;
    $check = validate_survival_map($rows);
    return ['rows' => $rows, 'meta' => ['source' => 'fallback', 'model' => null, 'theme' => 'classic', 'seed' => 0, 'attempts' => 1, 'stats' => $check['stats']]];
}

/**
 * Generates one survival map, preferring the configured LLM and falling back locally.
 * @return array{rows:string[],meta:array<string,mixed>}
 */
function generate_survival_map(?string $theme = null, int $difficulty = 1, array $context = []): array
{
    $startedAt = microtime(true);
    $requestGroup = bin2hex(random_bytes(16));
    $transport = (string)($context['transport'] ?? 'api');
    if (!in_array($transport, ['api', 'mcp', 'cli'], true)) {
        $transport = 'api';
    }
    $theme = ($theme !== null && trim($theme) !== '') ? trim($theme) : MAP_THEMES[random_int(0, count(MAP_THEMES) - 1)];
    $difficulty = max(1, min(10, $difficulty));
    $seed = random_int(1000, 999999);
    $providers = survival_ai_providers();
    $errors = [];
    $tried = [];
    $totalAttempts = 0;

    foreach ($providers as $ai) {
        $tried[] = $ai['name'];
        $messages = [
            ['role' => 'system', 'content' => survival_map_system_prompt()],
            ['role' => 'user', 'content' => survival_user_prompt($theme, $seed, $difficulty)],
        ];
        for ($i = 1; $i <= $ai['attempts']; $i++) {
            $totalAttempts++;
            $content = null;
            $apiFailed = false;
            $feedback = '';
            $callContext = [
                'request_group' => $requestGroup,
                'transport' => $transport,
                'attempt_no' => $totalAttempts,
                'provider_attempt' => $i,
                'is_retry' => $totalAttempts > 1,
            ];
            try {
                $response = survival_call_ai($messages, $ai, $callContext);
                $content = $response['content'];
                $rows = survival_extract_rows($content);
                if ($rows === null) {
                    $errors[] = "{$ai['name']}: response did not contain a JSON object with rows";
                    $feedback = 'Your previous answer was not valid JSON in the required {"rows":[...]} shape. Return ONLY that JSON object, 17 strings of 13 characters.';
                } else {
                    $rows = survival_repair_map($rows);
                    if ($rows === null) {
                        $errors[] = "{$ai['name']}: map rows must be 17 strings of 13 allowed characters (. B S W T I E)";
                        $feedback = 'Your previous map had rows that were not 17 rows of 13 characters or used unsupported characters. Return ONLY a corrected JSON object {"rows":[...]} with 17 strings of exactly 13 characters from . B S W T I E.';
                    } else {
                        $check = validate_survival_map($rows);
                        if ($check['valid']) {
                            $result = ['rows' => $rows, 'meta' => [
                                'source' => 'ai',
                                'provider' => $ai['name'],
                                'model' => $ai['model'],
                                'theme' => $theme,
                                'seed' => $seed,
                                'difficulty' => $difficulty,
                                'attempts' => $i,
                                'stats' => $check['stats'],
                            ]];
                            record_map_run($result['meta'], (int)round((microtime(true) - $startedAt) * 1000));
                            return $result;
                        }
                        $errors[] = "{$ai['name']}: " . implode('; ', $check['errors']);
                        $feedback = "Your map failed the automatic validation:\n- " . implode("\n- ", $check['errors'])
                            . "\nFix every issue and return ONLY the corrected JSON object {\"rows\":[...]}.";
                    }
                }
            } catch (Throwable $e) {
                // Transport / HTTP errors (429 quota, 401 bad key, timeout, DNS): move to the next provider.
                $apiFailed = true;
                $errors[] = $e->getMessage();
                error_log('battlecity map_ai [' . $ai['name'] . ']: ' . $e->getMessage());
            }
            if ($apiFailed || $i >= $ai['attempts']) {
                break;
            }
            $messages[] = ['role' => 'assistant', 'content' => is_string($content) ? mb_substr($content, 0, 1400) : '{}'];
            $messages[] = ['role' => 'user', 'content' => $feedback];
        }
    }
    if (!$providers) {
        $errors[] = 'no map_ai provider is configured';
    }

    $fallback = generate_survival_map_fallback($theme, $difficulty);
    $fallback['meta']['source'] = 'fallback';
    $fallback['meta']['provider'] = null;
    $fallback['meta']['model'] = null;
    $fallback['meta']['theme'] = $theme;
    $fallback['meta']['seed'] = $seed;
    $fallback['meta']['difficulty'] = $difficulty;
    $fallback['meta']['attempts'] = $totalAttempts;
    $fallback['meta']['providers_tried'] = $tried;
    $fallback['meta']['errors'] = array_slice($errors, 0, 6);
    record_map_run($fallback['meta'], (int)round((microtime(true) - $startedAt) * 1000));
    return $fallback;
}

/**
 * Repairs small rule violations in a model map (fixed rows, stray eagles, over-limit terrain,
 * missing minimum bricks/steel) while keeping reachability intact. Returns null when the rows
 * are not even 17x13 of allowed characters.
 * @param mixed $rows
 * @return string[]|null
 */
function survival_repair_map($rows): ?array
{
    if (!is_array($rows) || count($rows) !== MAP_ROWS) return null;
    $grid = [];
    foreach (array_values($rows) as $r => $row) {
        if (!is_string($row) || strlen($row) !== MAP_COLS) return null;
        $chars = str_split($row);
        foreach ($chars as $ch) {
            if (strpos(MAP_ALLOWED, $ch) === false) return null;
        }
        $grid[$r] = $chars;
    }
    $prev = MAP_ROWS - 2;
    $last = MAP_ROWS - 1;
    $grid[$prev] = str_split(MAP_BASE_ROW_15);
    $grid[$last] = str_split(MAP_BASE_ROW_16);
    foreach (MAP_ENEMY_SPAWNS as [$r, $c]) $grid[$r][$c] = '.';
    for ($r = 0; $r < $prev; $r++) {
        for ($c = 0; $c < MAP_COLS; $c++) {
            if ($grid[$r][$c] === 'E') $grid[$r][$c] = '.';
        }
    }

    $toRows = static function (array $g): array {
        return array_map(static fn(array $chars): string => implode('', $chars), $g);
    };
    $structureErrors = static function (array $g) use ($toRows): array {
        $check = validate_survival_map($toRows($g));
        return array_values(array_filter($check['errors'], static fn(string $e): bool => !str_contains($e, ' count ')));
    };
    $counts = static function (array $g, string $kind): int {
        $n = 0;
        foreach ($g as $chars) foreach ($chars as $ch) if ($ch === $kind) $n++;
        return $n;
    };
    $shufflePositions = static function (array $g, string $kind) use ($prev): array {
        $pos = [];
        for ($r = 0; $r < $prev; $r++) {
            for ($c = 0; $c < MAP_COLS; $c++) if ($g[$r][$c] === $kind) $pos[] = [$r, $c];
        }
        shuffle($pos);
        return $pos;
    };

    // Trim over-limit terrain to '.'; removing obstacles never hurts reachability.
    $max = ['T' => 14, 'I' => 14, 'W' => 10, 'S' => 16, 'B' => 62];
    foreach ($max as $kind => $limit) {
        $excess = $counts($grid, $kind) - $limit;
        if ($excess <= 0) continue;
        foreach (array_slice($shufflePositions($grid, $kind), 0, $excess) as [$r, $c]) {
            $grid[$r][$c] = '.';
        }
    }

    // Add missing minimum steel/bricks only where reachability and open spawn areas stay valid.
    $minimums = ['S' => 2, 'B' => 18];
    $protected = [0 * MAP_COLS + 0 => true, 0 * MAP_COLS + 6 => true, 0 * MAP_COLS + 12 => true];
    foreach ($minimums as $kind => $minCount) {
        $guard = 0;
        while ($counts($grid, $kind) < $minCount && $guard < 60) {
            $guard++;
            $candidates = [];
            for ($r = 0; $r < $prev; $r++) {
                for ($c = 0; $c < MAP_COLS; $c++) {
                    if ($grid[$r][$c] === '.' && !isset($protected[$r * MAP_COLS + $c])) $candidates[] = [$r, $c];
                }
            }
            shuffle($candidates);
            $placed = false;
            foreach ($candidates as [$r, $c]) {
                $grid[$r][$c] = $kind;
                if (!$structureErrors($grid)) {
                    $placed = true;
                    break;
                }
                $grid[$r][$c] = '.';
            }
            if (!$placed) break;
        }
    }

    return $toRows($grid);
}

/** Simple per-IP throttle for the public map endpoint. Returns false when over the limit. */
function survival_map_throttle(string $ip, int $limit = 20, int $windowSeconds = 60): bool
{
    $dir = sys_get_temp_dir();
    $file = rtrim($dir, '/\\') . DIRECTORY_SEPARATOR . 'bc_map_limit_' . sha1($ip) . '.json';
    $now = time();
    $stamps = [];
    $fp = @fopen($file, 'c+');
    if ($fp === false) {
        return true; // throttle storage unavailable: fail open
    }
    try {
        if (flock($fp, LOCK_EX)) {
            $raw = stream_get_contents($fp);
            $decoded = json_decode((string)$raw, true);
            if (is_array($decoded)) {
                $stamps = array_values(array_filter($decoded, static fn($t): bool => is_int($t) && $t > $now - $windowSeconds));
            }
            if (count($stamps) >= $limit) {
                flock($fp, LOCK_UN);
                return false;
            }
            $stamps[] = $now;
            ftruncate($fp, 0);
            rewind($fp);
            fwrite($fp, json_encode($stamps));
            fflush($fp);
            flock($fp, LOCK_UN);
        }
    } finally {
        fclose($fp);
    }
    return true;
}
