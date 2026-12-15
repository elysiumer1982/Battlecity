<?php
declare(strict_types=1);

require_once __DIR__ . '/src/Db.php';
require_once __DIR__ . '/src/Maps.php';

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
        header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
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
    // one row per player: their best run, earliest first on a tie
    $stmt = db()->prepare(
        'SELECT username, score, stage, kills, result, mode, created_at FROM (
             SELECT u.username, s.score, s.stage, s.kills, s.result, s.mode, s.created_at,
                    ROW_NUMBER() OVER (PARTITION BY s.user_id ORDER BY s.score DESC, s.created_at ASC) AS rn
             FROM bc_scores s JOIN bc_users u ON u.id = s.user_id
         ) t
         WHERE rn = 1
         ORDER BY score DESC, created_at ASC LIMIT ?'
    );
    $stmt->bindValue(1, $limit, PDO::PARAM_INT);
    $stmt->execute();
    send(200, ['scores' => $stmt->fetchAll()]);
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
        $map = generate_survival_map($theme, $difficulty);
    } catch (Throwable $e) {
        error_log('battlecity survival map: ' . $e->getMessage());
        $map = generate_survival_map_fallback($theme, $difficulty);
    }
    send(200, ['ok' => true, 'rows' => $map['rows'], 'meta' => $map['meta']]);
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
        'POST /register' => 'handle_register',
        'POST /login' => 'handle_login',
        'POST /logout' => 'handle_logout',
        'GET /me' => fn() => send(200, ['user' => require_user()]),
        'POST /scores' => 'handle_submit_score',
        'GET /scores' => 'handle_leaderboard',
        'POST /maps/survival' => 'handle_survival_map',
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
