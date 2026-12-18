<?php
declare(strict_types=1);

require_once __DIR__ . '/src/Db.php';
require_once __DIR__ . '/src/Host.php';
require_once __DIR__ . '/src/Monitor.php';
require_once __DIR__ . '/src/Maps.php';
require_once __DIR__ . '/src/CustomMaps.php';
require_once __DIR__ . '/src/EditorMaps.php';

const MAX_SCORE = 24000;      // 3 stages x 20 enemies x 400 points (armor), with headroom checked per kill below
const MAX_KILLS = 60;         // 3 stages x 20 enemies
const MAX_SURVIVAL_STAGE = 255;
const MAX_SURVIVAL_KILLS = 5100;   // 255 stages x 20 enemies
const MAX_SURVIVAL_SCORE = 2040000; // 255 stages x 20 enemies x 400 points
const POINTS_PER_KILL = 400;  // highest enemy value
const TOKEN_HEX = '/^[a-f0-9]{64}$/';

function send(int $status, array $body): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function fail(int $status, string $message): void
{
    send($status, ['error' => $message]);
}

function cors(): void
{
    $origins = app_config()['cors_origins'] ?? [];
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin !== '' && in_array($origin, $origins, true)) {
        header('Access-Control-Allow-Origin: ' . $origin);
        header('Vary: Origin');
        header('Access-Control-Allow-Headers: Authorization, Content-Type');
        header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
    }
}

function json_body(): array
{
    $raw = file_get_contents('php://input', false, null, 0, 4096);
    if ($raw === false || $raw === '') {
        return [];
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        fail(400, 'body must be a JSON object');
    }
    return $data;
}

function issue_token(int $userId): string
{
    $token = bin2hex(random_bytes(32));
    $days = (int) (app_config()['token_days'] ?? 30);
    $stmt = db()->prepare('INSERT INTO bc_tokens (token_hash, user_id, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? DAY))');
    $stmt->execute([hash('sha256', $token), $userId, $days]);
    return $token;
}

function bearer_token(): ?string
{
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if (!preg_match('/^Bearer\s+(\S+)$/i', $header, $m) || !preg_match(TOKEN_HEX, $m[1])) {
        return null;
    }
    return $m[1];
}

function current_user(): ?array
{
    $token = bearer_token();
    if ($token === null) {
        return null;
    }
    $stmt = db()->prepare(
        'SELECT u.id, u.username FROM bc_tokens t JOIN bc_users u ON u.id = t.user_id
         WHERE t.token_hash = ? AND t.expires_at > NOW()'
    );
    $stmt->execute([hash('sha256', $token)]);
    return $stmt->fetch() ?: null;
}

function require_user(): array
{
    $user = current_user();
    if ($user === null) {
        fail(401, 'sign in required');
    }
    return $user;
}

function valid_username(string $name): bool
{
    return (bool) preg_match('/^[A-Za-z0-9_]{3,20}$/', $name);
}

function valid_password(string $pw): bool
{
    $len = strlen($pw);
    return $len >= 8 && $len <= 72;
}

function handle_register(): void
{
    $in = json_body();
    $name = is_string($in['username'] ?? null) ? $in['username'] : '';
    $pw = is_string($in['password'] ?? null) ? $in['password'] : '';
    if (!valid_username($name)) fail(422, 'username: 3-20 letters, digits or _');
    if (!valid_password($pw)) fail(422, 'password: 8-72 characters');
    try {
        $stmt = db()->prepare('INSERT INTO bc_users (username, password_hash) VALUES (?, ?)');
        $stmt->execute([$name, password_hash($pw, PASSWORD_DEFAULT)]);
    } catch (PDOException $e) {
        if ($e->getCode() === '23000') fail(409, 'username is taken');
        throw $e;
    }
    $id = (int) db()->lastInsertId();
    send(201, ['token' => issue_token($id), 'user' => ['id' => $id, 'username' => $name]]);
}

function handle_login(): void
{
    $in = json_body();
    $name = is_string($in['username'] ?? null) ? $in['username'] : '';
    $pw = is_string($in['password'] ?? null) ? $in['password'] : '';
    $stmt = db()->prepare('SELECT id, username, password_hash FROM bc_users WHERE username = ?');
    $stmt->execute([$name]);
    $row = $stmt->fetch();
    // verify even for unknown users so response time does not reveal which names exist
    $hash = is_array($row) ? $row['password_hash'] : password_hash('dummy-password', PASSWORD_DEFAULT);
    $ok = password_verify($pw, $hash);
    if (!is_array($row) || !$ok) fail(401, 'wrong username or password');
    send(200, ['token' => issue_token((int) $row['id']), 'user' => ['id' => (int) $row['id'], 'username' => $row['username']]]);
}

function handle_logout(): void
{
    $token = bearer_token();
    if ($token !== null) {
        db()->prepare('DELETE FROM bc_tokens WHERE token_hash = ?')->execute([hash('sha256', $token)]);
    }
    send(200, ['ok' => true]);
}

function handle_submit_score(): void
{
    $user = require_user();
    $in = json_body();
    $score = $in['score'] ?? null;
    $stage = $in['stage'] ?? null;
    $kills = $in['kills'] ?? null;
    $result = $in['result'] ?? null;
    $mode = $in['mode'] ?? 'campaign';
    if (!in_array($mode, ['campaign', 'survival'], true)) fail(422, 'mode: campaign or survival');
    if (!is_int($score) || $score < 0) fail(422, 'score: non-negative integer');
    if (!is_int($stage) || !is_int($kills) || $kills < 0) fail(422, 'stage and kills must be integers');
    if (!in_array($result, ['gameover', 'victory'], true)) fail(422, 'result: gameover or victory');
    if ($mode === 'survival') {
        if ($score > MAX_SURVIVAL_SCORE) fail(422, 'score: integer 0-' . MAX_SURVIVAL_SCORE);
        if ($stage < 1 || $stage > MAX_SURVIVAL_STAGE) fail(422, 'stage: 1-' . MAX_SURVIVAL_STAGE);
        if ($kills > MAX_SURVIVAL_KILLS) fail(422, 'kills: integer 0-' . MAX_SURVIVAL_KILLS);
        if ($result !== 'gameover') fail(422, 'survival runs end with gameover');
        if ($kills > $stage * 20) fail(422, 'kills do not fit the survival stage');
        if ($score > $kills * POINTS_PER_KILL) fail(422, 'score is higher than the kills allow');
    } else {
        if ($score > MAX_SCORE) fail(422, 'score: integer 0-' . MAX_SCORE);
        if ($stage < 1 || $stage > 3) fail(422, 'stage: 1-3');
        if ($kills > MAX_KILLS) fail(422, 'kills: integer 0-' . MAX_KILLS);
        if ($score > $kills * POINTS_PER_KILL) fail(422, 'score is higher than the kills allow');
        if ($result === 'victory' && ($stage !== 3 || $kills !== MAX_KILLS)) fail(422, 'victory needs stage 3 and 60 kills');
        if ($stage < 3 && $kills > ($stage - 1) * 20 + 20) fail(422, 'kills do not fit the stage');
    }

    $stmt = db()->prepare('INSERT INTO bc_scores (user_id, score, stage, kills, result, mode) VALUES (?, ?, ?, ?, ?, ?)');
    $stmt->execute([$user['id'], $score, $stage, $kills, $result, $mode]);
    $id = (int) db()->lastInsertId();
    $rank = db()->prepare('SELECT COUNT(*) + 1 FROM (SELECT user_id, MAX(score) AS best FROM bc_scores GROUP BY user_id) t WHERE t.best > ?');
    $rank->execute([$score]);
    send(201, ['id' => $id, 'rank' => (int) $rank->fetchColumn(), 'username' => $user['username']]);
}

function handle_leaderboard(): void
{
    $limit = isset($_GET['limit']) && ctype_digit((string) $_GET['limit']) ? (int) $_GET['limit'] : 10;
    $limit = max(1, min(50, $limit));
    $username = isset($_GET['username']) && is_string($_GET['username']) ? trim($_GET['username']) : '';
    if (strlen($username) > 20) $username = substr($username, 0, 20);
    // One row per player: their best run, earliest first on a tie. The rank is assigned
    // before the optional login filter so a searched player still shows their real rank.
    $sql = 'SELECT username, score, stage, kills, result, mode, created_at, `rank` FROM (
                SELECT username, score, stage, kills, result, mode, created_at,
                       ROW_NUMBER() OVER (ORDER BY score DESC, created_at ASC) AS `rank`
                FROM (
                    SELECT u.username, s.score, s.stage, s.kills, s.result, s.mode, s.created_at,
                           ROW_NUMBER() OVER (PARTITION BY s.user_id ORDER BY s.score DESC, s.created_at ASC) AS rn
                    FROM bc_scores s JOIN bc_users u ON u.id = s.user_id
                ) best
                WHERE rn = 1
            ) ranked';
    if ($username !== '') {
        // Substring match, case-insensitive under the table collation; LOCATE keeps
        // '%' and '_' literal instead of treating them as LIKE wildcards.
        $sql .= ' WHERE LOCATE(?, username) > 0';
    }
    $sql .= ' ORDER BY `rank` LIMIT ?';
    $stmt = db()->prepare($sql);
    $pos = 1;
    if ($username !== '') $stmt->bindValue($pos++, $username, PDO::PARAM_STR);
    $stmt->bindValue($pos, $limit, PDO::PARAM_INT);
    $stmt->execute();
    send(200, ['scores' => $stmt->fetchAll(), 'username' => $username !== '' ? $username : null]);
}

function prom_label(string $value): string
{
    return str_replace(['\\', '"', "\n"], ['\\\\', '\\"', '\\n'], $value);
}

function handle_metrics(): void
{
    $expected = trim((string)(app_config()['metrics']['token'] ?? ''));
    if ($expected === '') {
        http_response_code(404);
        header('Content-Type: text/plain; charset=utf-8');
        header('Cache-Control: no-store');
        echo "metrics endpoint is not configured\n";
        exit;
    }
    $header = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? '');
    $token = '';
    if (preg_match('/^Bearer\s+(\S+)$/i', $header, $m)) {
        $token = $m[1];
    }
    if ($token === '') {
        $token = (string)($_SERVER['HTTP_X_METRICS_TOKEN'] ?? '');
    }
    if ($token === '' || !hash_equals($expected, $token)) {
        http_response_code(401);
        header('WWW-Authenticate: Bearer realm="battlecity-metrics"');
        header('Content-Type: text/plain; charset=utf-8');
        header('Cache-Control: no-store');
        echo "unauthorized\n";
        exit;
    }

    $lines = [];
    $metric = static function (string $name, string $help, string $type, array $samples) use (&$lines): void {
        if (!$samples) {
            return;
        }
        $lines[] = "# HELP $name $help";
        $lines[] = "# TYPE $name $type";
        foreach ($samples as $sample) {
            [$labels, $value] = $sample;
            $lines[] = $labels === '' ? "$name $value" : $name . '{' . $labels . '} ' . $value;
        }
    };
    $metric('battlecity_up', 'Whether the BattleCity API is responding.', 'gauge', [['', 1]]);
    $metric('battlecity_info', 'BattleCity API build information.', 'gauge', [['service="api"', 1]]);

    // Host-level gauges: CPU utilization (from /proc/stat deltas between scrapes, load-average
    // fallback on the first/stale sample), memory used/available, and document-root disk usage.
    try {
        $host = host_metrics();
    } catch (Throwable $e) {
        $host = [];
        error_log('battlecity metrics host: ' . $e->getMessage());
    }
    if (isset($host['cpu_cores'])) {
        $metric('battlecity_host_cpu_cores', 'Host logical CPU cores.', 'gauge', [['', (int)$host['cpu_cores']]]);
    }
    if (isset($host['cpu_usage_percent'])) {
        $metric('battlecity_host_cpu_usage_percent', 'Host CPU utilization percentage.', 'gauge', [['', sprintf('%.2F', $host['cpu_usage_percent'])]]);
    }
    foreach (['load1', 'load5', 'load15'] as $loadKey) {
        if (isset($host[$loadKey])) {
            $metric('battlecity_host_' . $loadKey, 'Host ' . $loadKey . ' load average.', 'gauge', [['', sprintf('%.2F', $host[$loadKey])]]);
        }
    }
    if (isset($host['memory_total_bytes'])) {
        $metric('battlecity_host_memory_total_bytes', 'Host total RAM in bytes.', 'gauge', [['', (int)$host['memory_total_bytes']]]);
    }
    if (isset($host['memory_used_bytes'])) {
        $metric('battlecity_host_memory_used_bytes', 'Host used RAM in bytes.', 'gauge', [['', (int)$host['memory_used_bytes']]]);
    }
    if (isset($host['memory_available_bytes'])) {
        $metric('battlecity_host_memory_available_bytes', 'Host available RAM in bytes.', 'gauge', [['', (int)$host['memory_available_bytes']]]);
    }
    if (isset($host['memory_used_percent'])) {
        $metric('battlecity_host_memory_used_percent', 'Host RAM used percentage.', 'gauge', [['', sprintf('%.2F', $host['memory_used_percent'])]]);
    }
    if (isset($host['disk_total_bytes'])) {
        $metric('battlecity_host_disk_total_bytes', 'Host document-root filesystem total size in bytes.', 'gauge', [['', (int)$host['disk_total_bytes']]]);
    }
    if (isset($host['disk_used_bytes'])) {
        $metric('battlecity_host_disk_used_bytes', 'Host document-root filesystem used bytes.', 'gauge', [['', (int)$host['disk_used_bytes']]]);
    }
    if (isset($host['disk_free_bytes'])) {
        $metric('battlecity_host_disk_free_bytes', 'Host document-root filesystem free bytes.', 'gauge', [['', (int)$host['disk_free_bytes']]]);
    }
    if (isset($host['disk_used_percent'])) {
        $metric('battlecity_host_disk_used_percent', 'Host document-root filesystem used percentage.', 'gauge', [['', sprintf('%.2F', $host['disk_used_percent'])]]);
    }

    $pdo = null;
    $dbUp = 0;
    try {
        $pdo = db();
        $pdo->query('SELECT 1')->fetchColumn();
        $dbUp = 1;
    } catch (Throwable $e) {
        error_log('battlecity metrics db: ' . $e->getMessage());
    }
    $metric('battlecity_db_up', 'Whether the BattleCity database is reachable.', 'gauge', [['', $dbUp]]);

    if ($dbUp && $pdo !== null) {
        $scalar = static function (string $sql) use ($pdo): int {
            try {
                return (int)$pdo->query($sql)->fetchColumn();
            } catch (Throwable $e) {
                error_log('battlecity metrics query: ' . $e->getMessage());
                return 0;
            }
        };
        $metric('battlecity_users_total', 'Registered BattleCity users.', 'gauge', [
            ['', $scalar('SELECT COUNT(*) FROM bc_users')],
        ]);
        $scoresByMode = ['campaign' => 0, 'survival' => 0];
        try {
            foreach ($pdo->query('SELECT mode, COUNT(*) AS c FROM bc_scores GROUP BY mode') as $row) {
                $m = (string)($row['mode'] ?? '');
                if (isset($scoresByMode[$m])) {
                    $scoresByMode[$m] = (int)$row['c'];
                }
            }
        } catch (Throwable $e) {
            error_log('battlecity metrics scores: ' . $e->getMessage());
        }
        $scoreSamples = [];
        foreach ($scoresByMode as $mode => $count) {
            $scoreSamples[] = ['mode="' . prom_label($mode) . '"', $count];
        }
        $metric('battlecity_scores_total', 'Saved score submissions by game mode.', 'gauge', $scoreSamples);
        $metric('battlecity_scores_max', 'Highest saved score.', 'gauge', [
            ['', $scalar('SELECT COALESCE(MAX(score), 0) FROM bc_scores')],
        ]);
        $metric('battlecity_scores_last_24h', 'Saved score submissions in the last 24 hours.', 'gauge', [
            ['', $scalar('SELECT COUNT(*) FROM bc_scores WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)')],
        ]);
        $metric('battlecity_active_tokens', 'Non-expired login sessions.', 'gauge', [
            ['', $scalar('SELECT COUNT(*) FROM bc_tokens WHERE expires_at > NOW()')],
        ]);
        $metric('battlecity_migrations_applied', 'Applied database migrations.', 'gauge', [
            ['', $scalar('SELECT COUNT(*) FROM bc_migrations')],
        ]);
        $metric('battlecity_last_score_timestamp_seconds', 'Timestamp of the latest saved score.', 'gauge', [
            ['', $scalar('SELECT COALESCE(UNIX_TIMESTAMP(MAX(created_at)), 0) FROM bc_scores')],
        ]);
        $metric('battlecity_last_user_timestamp_seconds', 'Timestamp of the latest registered user.', 'gauge', [
            ['', $scalar('SELECT COALESCE(UNIX_TIMESTAMP(MAX(created_at)), 0) FROM bc_users')],
        ]);

        $runs = ['runs' => [], 'attempts' => [], 'latency' => [], 'errors' => []];
        try {
            $rows = $pdo->query(
                "SELECT source, COALESCE(provider, '') AS provider, COUNT(*) AS runs,
                        COALESCE(SUM(attempts), 0) AS attempts,
                        COALESCE(SUM(latency_ms), 0) AS latency_ms,
                        COALESCE(SUM(error_count), 0) AS errors
                 FROM bc_map_runs GROUP BY source, provider"
            )->fetchAll();
            foreach ($rows as $row) {
                $labels = 'source="' . prom_label((string)$row['source'])
                    . '",provider="' . prom_label((string)$row['provider']) . '"';
                $runs['runs'][] = [$labels, (int)$row['runs']];
                $runs['attempts'][] = [$labels, (int)$row['attempts']];
                $runs['latency'][] = [$labels, (int)$row['latency_ms']];
                $runs['errors'][] = [$labels, (int)$row['errors']];
            }
        } catch (Throwable $e) {
            error_log('battlecity metrics map_runs: ' . $e->getMessage());
        }
        $metric('battlecity_map_runs_total', 'Survival map generations by source and provider.', 'counter', $runs['runs']);
        $metric('battlecity_map_attempts_total', 'AI attempts used for survival map generations.', 'counter', $runs['attempts']);
        $metric('battlecity_map_latency_ms_total', 'Total latency of survival map generations in milliseconds.', 'counter', $runs['latency']);
        $metric('battlecity_map_errors_total', 'Errors logged during survival map generations.', 'counter', $runs['errors']);

        // Per-model-request metrics and MCP tool calls (migration 004). Every query is guarded so
        // an older host without the monitoring tables still serves the base metrics.
        $model = [
            'requests' => [], 'retries' => [], 'prompt_tokens' => [], 'completion_tokens' => [],
            'cost_usd' => [], 'duration_ms' => [], 'errors' => [],
        ];
        $toolCalls = ['calls' => [], 'duration_ms' => []];
        try {
            $rows = $pdo->query(
                "SELECT COALESCE(provider, '') AS provider, COALESCE(model, '') AS model,
                        status, COUNT(*) AS requests
                 FROM bc_model_requests GROUP BY provider, model, status"
            )->fetchAll();
            foreach ($rows as $row) {
                $labels = 'provider="' . prom_label((string)$row['provider'])
                    . '",model="' . prom_label((string)$row['model'])
                    . '",status="' . prom_label((string)$row['status']) . '"';
                $model['requests'][] = [$labels, (int)$row['requests']];
            }
            $rows = $pdo->query(
                "SELECT COALESCE(provider, '') AS provider, COALESCE(model, '') AS model,
                        COALESCE(SUM(is_retry = 1), 0) AS retries,
                        COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
                        COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
                        COALESCE(SUM(cost_usd), 0) AS cost_usd,
                        COALESCE(SUM(duration_ms), 0) AS duration_ms
                 FROM bc_model_requests GROUP BY provider, model"
            )->fetchAll();
            foreach ($rows as $row) {
                $labels = 'provider="' . prom_label((string)$row['provider'])
                    . '",model="' . prom_label((string)$row['model']) . '"';
                $model['retries'][] = [$labels, (int)$row['retries']];
                $model['prompt_tokens'][] = [$labels, (int)$row['prompt_tokens']];
                $model['completion_tokens'][] = [$labels, (int)$row['completion_tokens']];
                $model['cost_usd'][] = [$labels, sprintf('%.6F', (float)$row['cost_usd'])];
                $model['duration_ms'][] = [$labels, (int)$row['duration_ms']];
            }
            $rows = $pdo->query(
                "SELECT COALESCE(error_type, 'unknown') AS error_type, COUNT(*) AS count
                 FROM bc_model_requests WHERE status = 'error' GROUP BY error_type"
            )->fetchAll();
            foreach ($rows as $row) {
                $model['errors'][] = ['error_type="' . prom_label((string)$row['error_type']) . '"', (int)$row['count']];
            }
        } catch (Throwable $e) {
            error_log('battlecity metrics model_requests: ' . $e->getMessage());
        }
        try {
            $rows = $pdo->query(
                "SELECT tool, ok, COUNT(*) AS calls, COALESCE(SUM(duration_ms), 0) AS duration_ms
                 FROM bc_tool_calls GROUP BY tool, ok"
            )->fetchAll();
            foreach ($rows as $row) {
                $labels = 'tool="' . prom_label((string)$row['tool'])
                    . '",status="' . (!empty($row['ok']) ? 'ok' : 'error') . '"';
                $toolCalls['calls'][] = [$labels, (int)$row['calls']];
                $toolCalls['duration_ms'][] = [$labels, (int)$row['duration_ms']];
            }
        } catch (Throwable $e) {
            error_log('battlecity metrics tool_calls: ' . $e->getMessage());
        }
        $metric('battlecity_model_requests_total', 'AI model requests by provider, model and status.', 'counter', $model['requests']);
        $metric('battlecity_model_retries_total', 'AI model request retries by provider and model.', 'counter', $model['retries']);
        $metric('battlecity_model_prompt_tokens_total', 'Prompt tokens sent to AI models.', 'counter', $model['prompt_tokens']);
        $metric('battlecity_model_completion_tokens_total', 'Completion tokens returned by AI models.', 'counter', $model['completion_tokens']);
        $metric('battlecity_model_cost_usd_total', 'Estimated AI model cost in USD by provider and model.', 'counter', $model['cost_usd']);
        $metric('battlecity_model_duration_ms_total', 'Total AI model request duration in milliseconds.', 'counter', $model['duration_ms']);
        $metric('battlecity_model_errors_total', 'Failed AI model requests by error type.', 'counter', $model['errors']);
        $metric('battlecity_mcp_tool_calls_total', 'MCP tool calls by tool and status.', 'counter', $toolCalls['calls']);
        $metric('battlecity_mcp_tool_duration_ms_total', 'Total MCP tool call duration in milliseconds by tool and status.', 'counter', $toolCalls['duration_ms']);
    }

    http_response_code(200);
    header('Content-Type: text/plain; version=0.0.4; charset=utf-8');
    header('Cache-Control: no-store');
    echo implode("\n", $lines) . "\n";
    exit;
}

function handle_survival_map(): void
{
    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    if (!survival_map_throttle($ip)) {
        fail(429, 'too many map requests, try again shortly');
    }
    $in = json_body();
    $theme = isset($in['theme']) && is_string($in['theme']) ? trim($in['theme']) : null;
    $difficulty = isset($in['difficulty']) && is_int($in['difficulty']) ? $in['difficulty'] : 1;
    try {
        $map = generate_survival_map($theme, $difficulty, ['transport' => 'api']);
    } catch (Throwable $e) {
        error_log('battlecity survival map: ' . $e->getMessage());
        $map = generate_survival_map_fallback($theme, $difficulty);
    }
    send(200, ['ok' => true, 'rows' => $map['rows'], 'meta' => $map['meta']]);
}

function monitor_request_action(): string
{
    $action = (string)($_GET['action'] ?? $_POST['action'] ?? 'summary');
    return strtolower(trim($action)) !== '' ? strtolower(trim($action)) : 'summary';
}

function handle_monitoring(): void
{
    $cfg = app_config();
    $expected = trim((string)($cfg['monitoring']['token'] ?? ''));
    if ($expected === '') {
        http_response_code(404);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode(['ok' => false, 'error' => 'monitoring is not configured']);
        exit;
    }
    if (!monitor_auth_ok($cfg)) {
        http_response_code(401);
        header('WWW-Authenticate: Bearer realm="battlecity-monitoring"');
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode(['ok' => false, 'error' => 'unauthorized']);
        exit;
    }
    $action = monitor_request_action();
    $period = isset($_GET['period']) ? (string)$_GET['period'] : (isset($_POST['period']) ? (string)$_POST['period'] : '24h');
    $from = isset($_GET['from']) ? (string)$_GET['from'] : (isset($_POST['from']) ? (string)$_POST['from'] : null);
    $to = isset($_GET['to']) ? (string)$_GET['to'] : (isset($_POST['to']) ? (string)$_POST['to'] : null);
    $dryRun = !empty($_GET['dry_run']) || !empty($_POST['dry_run']);
    $force = !empty($_GET['force']) || !empty($_POST['force']);

    try {
        if ($action === 'status') {
            $summary = monitor_summary('24h');
            send(200, [
                'ok' => true,
                'service' => 'battlecity',
                'db_up' => true,
                'checked_at' => gmdate('c'),
                'host' => $summary['host'] ?? [],
                'last_24h' => $summary['totals'],
                'budget' => $summary['budget'],
                'latest_requests' => array_slice($summary['top_slowest'], 0, 3),
                'recent_errors' => array_slice($summary['recent_errors'], 0, 3),
            ]);
        }
        if ($action === 'summary') {
            send(200, ['ok' => true] + monitor_summary($period, $from, $to));
        }
        if ($action === 'report') {
            $reportPeriod = isset($_GET['period']) ? (string)$_GET['period']
                : (isset($_POST['period']) ? (string)$_POST['period'] : 'week');
            $report = monitor_report($reportPeriod, $from, $to, $dryRun);
            send(200, $report);
        }
        if ($action === 'check_alerts') {
            send(200, ['ok' => true] + monitor_check_alerts($dryRun, $force));
        }
        if ($action === 'notifications') {
            $limit = isset($_GET['limit']) && ctype_digit((string)$_GET['limit']) ? (int)$_GET['limit'] : 20;
            send(200, ['ok' => true, 'notifications' => monitor_notifications($limit)]);
        }
        if ($action === 'test_email') {
            if ($dryRun) {
                send(200, ['ok' => true, 'dry_run' => true, 'would_send_to' => trim((string)(app_config()['monitoring']['email']['to'] ?? ''))]);
            }
            $sendResult = monitor_send_email(
                'BattleCity: тестовое письмо мониторинга',
                "Это тестовое письмо от BattleCity Monitor.\n\n"
                . 'Канал доставки настроен. Еженедельный отчёт отправляется по понедельникам в 09:00 UTC; '
                . "немедленные алерты приходят при всплеске ошибок или превышении бюджета.\n\n"
                . 'Сводка доступна через /api/monitoring?action=summary.',
                'test'
            );
            send(200, ['ok' => (bool)$sendResult['ok'], 'email' => $sendResult]);
        }
        if ($action === 'pricing') {
            send(200, [
                'ok' => true,
                'budget_usd' => monitor_config()['budget_usd'],
                'currency' => monitor_config()['currency'],
                'default_pricing' => monitor_config()['default_pricing'],
                'pricing' => monitor_config()['pricing'],
                'note' => 'Estimated cost = tokens * configured USD per 1M tokens; free/local models can be set to 0.',
            ]);
        }
        send(400, ['ok' => false, 'error' => 'unknown action; use summary, status, report, check_alerts, notifications, test_email or pricing']);
    } catch (Throwable $e) {
        error_log('battlecity monitoring: ' . $e->getMessage());
        send(500, ['ok' => false, 'error' => 'monitoring query failed']);
    }
}

function handle_custom_maps_get(): void
{
    $viewer = current_user();
    $viewerId = $viewer !== null ? (int)$viewer['id'] : 0;
    if (isset($_GET['id']) && ctype_digit((string)$_GET['id'])) {
        $map = custom_map_get((int)$_GET['id'], $viewerId);
        if ($map === null) {
            fail(404, 'custom map not found');
        }
        send(200, ['map' => $map]);
        return;
    }
    $limit = isset($_GET['limit']) && ctype_digit((string)$_GET['limit']) ? (int)$_GET['limit'] : 24;
    send(200, ['maps' => custom_map_list($limit, $viewerId)]);
}

function handle_custom_map_upload(): void
{
    $user = current_user();
    $in = json_body();
    $result = custom_map_create($in, $user, (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown'));
    if (!$result['ok']) {
        if ($result['status'] === 429) fail(429, (string)$result['error']);
        if ($result['status'] === 422) fail(422, (string)$result['error']);
        fail(500, (string)($result['error'] ?? 'map upload failed'));
    }
    send(201, ['ok' => true, 'map' => $result['map']]);
}

function handle_custom_map_generate(): void
{
    $in = json_body();
    $desc = editor_map_parse_description($in['description'] ?? null);
    if (!$desc['valid']) {
        fail(422, (string)$desc['error']);
    }
    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    if (!custom_map_generate_throttle($ip)) {
        fail(429, 'too many map generations, try again shortly');
    }
    try {
        $result = generate_editor_map($desc['description'], ['transport' => 'api']);
    } catch (Throwable $e) {
        error_log('battlecity editor map generate: ' . $e->getMessage());
        $result = generate_editor_map_fallback($desc['description']);
    }
    send(200, [
        'ok' => true,
        'title' => $result['title'],
        'rows' => $result['rows'],
        'enemyCounts' => $result['enemyCounts'],
        'bonusRates' => $result['bonusRates'],
        'bonusLifetime' => $result['bonusLifetime'],
        'bonusSpawns' => $result['bonusSpawns'],
        'meta' => $result['meta'],
    ]);
}

function handle_custom_map_delete(): void
{
    $user = require_user();
    $in = json_body();
    $rawId = $in['id'] ?? ($_GET['id'] ?? null);
    if (!is_int($rawId) && !(is_string($rawId) && ctype_digit($rawId))) {
        fail(422, 'id: custom map integer id is required');
    }
    $id = (int)$rawId;
    if ($id <= 0) {
        fail(422, 'id: custom map integer id is required');
    }
    if (!custom_map_delete($id, (int)$user['id'])) {
        fail(404, 'custom map not found');
    }
    send(200, ['ok' => true, 'deleted' => $id]);
}

function route(): void
{
    $uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
    $pos = strpos($uri, '/api');
    $path = $pos === false ? $uri : substr($uri, $pos + 4);
    $path = '/' . trim($path, '/');
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    cors();
    if ($method === 'OPTIONS') {
        http_response_code(204);
        exit;
    }

    $routes = [
        'GET /health' => fn() => send(200, ['ok' => true, 'db' => (bool) db()->query('SELECT 1')->fetchColumn()]),
        'GET /metrics' => 'handle_metrics',
        'GET /monitoring' => 'handle_monitoring',
        'POST /monitoring' => 'handle_monitoring',
        'POST /register' => 'handle_register',
        'POST /login' => 'handle_login',
        'POST /logout' => 'handle_logout',
        'GET /me' => fn() => send(200, ['user' => require_user()]),
        'POST /scores' => 'handle_submit_score',
        'GET /scores' => 'handle_leaderboard',
        'POST /maps/survival' => 'handle_survival_map',
        'GET /maps/custom' => 'handle_custom_maps_get',
        'POST /maps/custom' => 'handle_custom_map_upload',
        'POST /maps/custom/generate' => 'handle_custom_map_generate',
        'DELETE /maps/custom' => 'handle_custom_map_delete',
    ];
    $key = "$method $path";
    if (!isset($routes[$key])) fail(404, 'not found');
    $routes[$key]();
}

try {
    route();
} catch (Throwable $e) {
    error_log('battlecity api: ' . $e->getMessage());
    fail(500, 'server error');
}
