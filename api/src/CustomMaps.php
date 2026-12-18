<?php
declare(strict_types=1);

// User-uploaded custom BattleCity maps (map editor). Rows are validated strictly before
// storage; uploads are rate limited per IP. Storage lives in bc_custom_maps (migration 005).

const CUSTOM_MAP_ROWS = 17;
const CUSTOM_MAP_COLS = 13;
const CUSTOM_MAP_ALLOWED = '.BSWTIE';
const CUSTOM_MAP_EAGLE = [16, 6];
const CUSTOM_MAP_SPAWNS = [[0, 0], [0, 6], [0, 12], [16, 3], [16, 9]];
const CUSTOM_MAP_TITLE_MAX = 40;
const CUSTOM_MAP_AUTHOR_MAX = 20;

/**
 * Validates a 17x13 custom map: allowed tiles, one fixed eagle, empty spawn cells, and every
 * non-steel/water/eagle cell reachable from all five spawns (bricks count as passable because
 * they can be destroyed). Also requires at least one non-hard neighbor beside the eagle.
 * Returns ['valid' => bool, 'errors' => string[], 'stats' => array].
 */
function custom_map_validate($rows): array
{
    $errors = [];
    $stats = ['bricks' => 0, 'steel' => 0, 'water' => 0, 'ice' => 0, 'bush' => 0, 'empty' => 0];
    if (!is_array($rows) || count($rows) !== CUSTOM_MAP_ROWS) {
        return ['valid' => false, 'errors' => ['map must be an array of 17 row strings'], 'stats' => $stats];
    }
    $grid = [];
    foreach (array_values($rows) as $r => $row) {
        if (!is_string($row) || strlen($row) !== CUSTOM_MAP_COLS) {
            $errors[] = "row $r must be a 13-character string";
            continue;
        }
        $chars = str_split($row);
        foreach ($chars as $c => $ch) {
            if (strpos(CUSTOM_MAP_ALLOWED, $ch) === false) {
                $errors[] = "row $r col $c has invalid character '$ch'";
            }
        }
        $grid[$r] = $chars;
    }
    if (count($grid) !== CUSTOM_MAP_ROWS || $errors) {
        return ['valid' => false, 'errors' => array_slice(array_values(array_unique($errors)), 0, 8), 'stats' => $stats];
    }
    $eagles = 0;
    $nonHard = 0;
    foreach ($grid as $r => $chars) {
        foreach ($chars as $c => $ch) {
            if ($ch === 'E') {
                $eagles++;
                if ($r !== CUSTOM_MAP_EAGLE[0] || $c !== CUSTOM_MAP_EAGLE[1]) {
                    $errors[] = 'eagle E must be at row 16 col 6';
                }
            }
            if ($ch === 'B') $stats['bricks']++;
            elseif ($ch === 'S') $stats['steel']++;
            elseif ($ch === 'W') $stats['water']++;
            elseif ($ch === 'I') $stats['ice']++;
            elseif ($ch === 'T') $stats['bush']++;
            elseif ($ch === '.') $stats['empty']++;
            if ($ch !== 'S' && $ch !== 'W' && $ch !== 'E') $nonHard++;
        }
    }
    if ($eagles !== 1) {
        $errors[] = 'exactly one eagle E is required at row 16 col 6';
    }
    foreach (CUSTOM_MAP_SPAWNS as [$r, $c]) {
        if (($grid[$r][$c] ?? '') !== '.') {
            $errors[] = "spawn row $r col $c must be '.'";
        }
    }
    if ($errors) {
        return ['valid' => false, 'errors' => array_values(array_unique($errors)), 'stats' => $stats];
    }

    $flood = static function (int $startR, int $startC) use ($grid): int {
        $seen = array_fill(0, CUSTOM_MAP_ROWS * CUSTOM_MAP_COLS, false);
        $stack = [[$startR, $startC]];
        $seen[$startR * CUSTOM_MAP_COLS + $startC] = true;
        $count = 0;
        while ($stack) {
            [$r, $c] = array_pop($stack);
            $count++;
            foreach ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [$dr, $dc]) {
                $nr = $r + $dr;
                $nc = $c + $dc;
                if ($nr < 0 || $nc < 0 || $nr >= CUSTOM_MAP_ROWS || $nc >= CUSTOM_MAP_COLS) continue;
                $idx = $nr * CUSTOM_MAP_COLS + $nc;
                if ($seen[$idx]) continue;
                $ch = $grid[$nr][$nc];
                if ($ch === 'S' || $ch === 'W' || $ch === 'E') continue;
                $seen[$idx] = true;
                $stack[] = [$nr, $nc];
            }
        }
        return $count;
    };
    foreach (CUSTOM_MAP_SPAWNS as [$r, $c]) {
        $reached = $flood($r, $c);
        if ($reached !== $nonHard) {
            $errors[] = "from spawn row $r col $c only $reached of $nonHard playable tiles are reachable (walled off area)";
        }
    }
    [$er, $ec] = CUSTOM_MAP_EAGLE;
    $adjacent = false;
    foreach ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [$dr, $dc]) {
        $nr = $er + $dr;
        $nc = $ec + $dc;
        if ($nr < 0 || $nc < 0 || $nr >= CUSTOM_MAP_ROWS || $nc >= CUSTOM_MAP_COLS) continue;
        if (!in_array($grid[$nr][$nc], ['S', 'W', 'E'], true)) {
            $adjacent = true;
            break;
        }
    }
    if (!$adjacent) {
        $errors[] = 'eagle is completely sealed by steel/water; leave at least one reachable tile beside it';
    }
    return ['valid' => !$errors, 'errors' => array_values(array_unique($errors)), 'stats' => $stats];
}

function custom_map_throttle(string $ip, int $limit = 20, int $windowSeconds = 600): bool
{
    $dir = sys_get_temp_dir();
    $file = rtrim($dir, '/\\') . DIRECTORY_SEPARATOR . 'bc_custom_map_limit_' . sha1($ip) . '.json';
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
            @ftruncate($fp, 0);
            @rewind($fp);
            @fwrite($fp, json_encode($stamps));
            @fflush($fp);
            flock($fp, LOCK_UN);
        }
        return true;
    } finally {
        @fclose($fp);
    }
}

function custom_map_clean_text(string $value, int $maxLen): string
{
    $value = preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $value) ?? '';
    $value = trim(preg_replace('/\s+/u', ' ', $value) ?? '');
    if (function_exists('mb_substr')) {
        return mb_substr($value, 0, $maxLen, 'UTF-8');
    }
    return substr($value, 0, $maxLen);
}

function custom_map_decode_row(array $row): array
{
    $rows = $row['map_rows'] ?? $row['rows'] ?? [];
    if (is_string($rows)) {
        $decoded = json_decode($rows, true);
        $rows = is_array($decoded) ? $decoded : [];
    }
    return [
        'id' => (int)($row['id'] ?? 0),
        'title' => (string)($row['title'] ?? ''),
        'author' => (string)($row['author'] ?? 'guest'),
        'rows' => array_values(array_map(static fn($r): string => (string)$r, is_array($rows) ? $rows : [])),
        'created_at' => (string)($row['created_at'] ?? ''),
    ];
}

function custom_map_list(int $limit = 24): array
{
    $limit = max(1, min(50, $limit));
    $stmt = db()->prepare('SELECT id, title, author, map_rows, created_at FROM bc_custom_maps ORDER BY id DESC LIMIT ?');
    $stmt->bindValue(1, $limit, PDO::PARAM_INT);
    $stmt->execute();
    $maps = [];
    foreach ($stmt->fetchAll() as $row) {
        $maps[] = custom_map_decode_row($row);
    }
    return $maps;
}

function custom_map_get(int $id): ?array
{
    $stmt = db()->prepare('SELECT id, title, author, map_rows, created_at FROM bc_custom_maps WHERE id = ?');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    return is_array($row) ? custom_map_decode_row($row) : null;
}

/**
 * Creates a custom map and returns ['ok' => bool, 'status' => int, 'map' => ?array, 'error' => ?string].
 * Signed-in uploads are attributed to the account username; guests may choose a display author.
 */
function custom_map_create(array $in, ?array $user, string $ip): array
{
    if (!custom_map_throttle($ip)) {
        return ['ok' => false, 'status' => 429, 'map' => null, 'error' => 'too many map uploads, try again shortly'];
    }
    $title = custom_map_clean_text(is_string($in['title'] ?? null) ? $in['title'] : '', CUSTOM_MAP_TITLE_MAX + 1);
    if ($title === '' || (function_exists('mb_strlen') ? mb_strlen($title, 'UTF-8') : strlen($title)) > CUSTOM_MAP_TITLE_MAX) {
        return ['ok' => false, 'status' => 422, 'map' => null, 'error' => 'title: 1-40 characters'];
    }
    if (is_array($user) && !empty($user['username'])) {
        $author = (string)$user['username'];
    } else {
        $rawAuthor = custom_map_clean_text(is_string($in['author'] ?? null) ? $in['author'] : '', CUSTOM_MAP_AUTHOR_MAX + 1);
        if ($rawAuthor === '') {
            $author = 'guest';
        } elseif (preg_match('/^[A-Za-z0-9_ .-]{1,20}$/', $rawAuthor)) {
            $author = $rawAuthor;
        } else {
            return ['ok' => false, 'status' => 422, 'map' => null, 'error' => 'author: 1-20 letters, digits, spaces or _.-'];
        }
    }
    $rowsInput = $in['rows'] ?? null;
    $check = custom_map_validate($rowsInput);
    if (!$check['valid']) {
        return ['ok' => false, 'status' => 422, 'map' => null, 'error' => 'map invalid: ' . implode('; ', array_slice($check['errors'], 0, 4))];
    }
    $rows = array_values(array_map(static fn($r): string => (string)$r, $rowsInput));
    $jsonRows = json_encode($rows, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if ($jsonRows === false) {
        return ['ok' => false, 'status' => 422, 'map' => null, 'error' => 'map could not be encoded'];
    }
    $stmt = db()->prepare('INSERT INTO bc_custom_maps (user_id, author, title, map_rows) VALUES (?, ?, ?, ?)');
    $stmt->execute([is_array($user) ? (int)$user['id'] : null, $author, $title, $jsonRows]);
    $id = (int)db()->lastInsertId();
    $map = custom_map_get($id);
    if ($map === null) {
        return ['ok' => false, 'status' => 500, 'map' => null, 'error' => 'map upload failed'];
    }
    return ['ok' => true, 'status' => 201, 'map' => $map, 'error' => null];
}
