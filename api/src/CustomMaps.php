<?php
declare(strict_types=1);

// User-uploaded custom BattleCity maps (map editor). Rows are validated strictly before
// storage; uploads are rate limited per IP. Storage lives in bc_custom_maps (migration 005,
// per-map bonus_rates added by migration 006, bonus_spawns/bonus_lifetime by migration 007,
// enemy_counts by migration 008).

const CUSTOM_MAP_ROWS = 17;
const CUSTOM_MAP_COLS = 13;
const CUSTOM_MAP_ALLOWED = '.BSWTIE';
const CUSTOM_MAP_EAGLE = [16, 6];
const CUSTOM_MAP_SPAWNS = [[0, 0], [0, 6], [0, 12], [16, 3], [16, 9]];
const CUSTOM_MAP_TITLE_MAX = 40;
const CUSTOM_MAP_AUTHOR_MAX = 20;
const CUSTOM_MAP_BONUS_TYPES = ['star', 'helmet', 'clock', 'grenade', 'shovel', 'life', 'frost', 'melt'];
const CUSTOM_MAP_BONUS_LIFETIME_DEFAULT = 24;
const CUSTOM_MAP_BONUS_LIFETIME_MIN = 1;
const CUSTOM_MAP_BONUS_LIFETIME_MAX = 600;
const CUSTOM_MAP_ENEMY_TYPES = ['basic', 'fast', 'armor', 'armata'];
const CUSTOM_MAP_ENEMY_COUNT_MAX_TOTAL = 100;

function custom_map_default_bonus_rates(): array
{
    return [
        'star' => 12, 'helmet' => 3, 'clock' => 3, 'grenade' => 3,
        'shovel' => 3, 'life' => 3, 'frost' => 3, 'melt' => 3,
    ];
}

/** Coerces stored JSON (or null/legacy maps) into a safe 8-key percentage map. */
function custom_map_normalize_bonus_rates($raw): array
{
    if (is_string($raw) && $raw !== '') {
        $decoded = json_decode($raw, true);
        $raw = is_array($decoded) ? $decoded : null;
    }
    if (!is_array($raw)) {
        return custom_map_default_bonus_rates();
    }
    $out = [];
    foreach (CUSTOM_MAP_BONUS_TYPES as $type) {
        $v = $raw[$type] ?? 0;
        $out[$type] = max(0, min(100, is_numeric($v) ? (int)round((float)$v) : 0));
    }
    return array_sum($out) > 100 ? custom_map_default_bonus_rates() : $out;
}

/**
 * Strict upload validation for bonusRates: null/omitted -> defaults; otherwise an object with
 * all eight bonus types as integer percentages 0-100 whose total is at most 100 (remainder
 * is the chance of no bonus drop).
 */
function custom_map_parse_bonus_rates($raw): array
{
    if ($raw === null) {
        return ['valid' => true, 'rates' => custom_map_default_bonus_rates(), 'error' => null];
    }
    if (!is_array($raw)) {
        return ['valid' => false, 'rates' => null, 'error' => 'bonusRates must be an object with all 8 bonus chances'];
    }
    $rates = [];
    foreach (CUSTOM_MAP_BONUS_TYPES as $type) {
        if (!array_key_exists($type, $raw)) {
            return ['valid' => false, 'rates' => null, 'error' => "bonusRates.$type is required"];
        }
        $v = $raw[$type];
        if (!is_int($v) && !(is_float($v) && floor($v) === $v)) {
            return ['valid' => false, 'rates' => null, 'error' => "bonusRates.$type must be an integer 0-100"];
        }
        $v = (int)$v;
        if ($v < 0 || $v > 100) {
            return ['valid' => false, 'rates' => null, 'error' => "bonusRates.$type must be 0-100"];
        }
        $rates[$type] = $v;
    }
    if (array_sum($rates) > 100) {
        return ['valid' => false, 'rates' => null, 'error' => 'bonusRates total must be 100 or less'];
    }
    return ['valid' => true, 'rates' => $rates, 'error' => null];
}

function custom_map_default_bonus_lifetime(): int
{
    return CUSTOM_MAP_BONUS_LIFETIME_DEFAULT;
}

/** Coerces a stored bonus lifetime (seconds) into the safe 1-600 range, defaulting to 24. */
function custom_map_normalize_bonus_lifetime($raw): int
{
    if (is_int($raw) || is_float($raw) || (is_string($raw) && $raw !== '')) {
        if (is_numeric($raw)) {
            $n = (float)$raw;
            if (is_finite($n) && floor($n) === $n) {
                $n = (int)$n;
                if ($n >= CUSTOM_MAP_BONUS_LIFETIME_MIN && $n <= CUSTOM_MAP_BONUS_LIFETIME_MAX) {
                    return $n;
                }
            }
        }
    }
    return CUSTOM_MAP_BONUS_LIFETIME_DEFAULT;
}

/**
 * Strict upload validation for bonusLifetime: null/omitted -> default 24 seconds; otherwise
 * an integer number of seconds from 1 to 600.
 */
function custom_map_parse_bonus_lifetime($raw): array
{
    if ($raw === null) {
        return ['valid' => true, 'value' => CUSTOM_MAP_BONUS_LIFETIME_DEFAULT, 'error' => null];
    }
    if (!is_int($raw) && !(is_float($raw) && floor($raw) === $raw)) {
        return ['valid' => false, 'value' => null, 'error' => 'bonusLifetime must be an integer 1-600'];
    }
    $n = (int)$raw;
    if ($n < CUSTOM_MAP_BONUS_LIFETIME_MIN || $n > CUSTOM_MAP_BONUS_LIFETIME_MAX) {
        return ['valid' => false, 'value' => null, 'error' => 'bonusLifetime must be an integer 1-600'];
    }
    return ['valid' => true, 'value' => $n, 'error' => null];
}

function custom_map_default_enemy_counts(): array
{
    return ['basic' => 14, 'fast' => 4, 'armor' => 2, 'armata' => 0];
}

/** Coerces stored enemy_counts JSON (or null/legacy maps) into safe basic/fast/armor counts. */
function custom_map_normalize_enemy_counts($raw): array
{
    if (is_string($raw) && $raw !== '') {
        $decoded = json_decode($raw, true);
        $raw = is_array($decoded) ? $decoded : null;
    }
    if (!is_array($raw)) {
        return custom_map_default_enemy_counts();
    }
    $out = [];
    $total = 0;
    foreach (CUSTOM_MAP_ENEMY_TYPES as $type) {
        $v = $raw[$type] ?? 0;
        $n = is_int($v) || is_float($v) ? (int)round(max(0, min(CUSTOM_MAP_ENEMY_COUNT_MAX_TOTAL, (float)$v))) : 0;
        $out[$type] = $n;
        $total += $n;
    }
    if ($total < 1 || $total > CUSTOM_MAP_ENEMY_COUNT_MAX_TOTAL) {
        return custom_map_default_enemy_counts();
    }
    return $out;
}

/**
 * Strict upload validation for enemyCounts: null/omitted -> classic defaults (14 basic,
 * 4 fast, 2 armor, 0 armata); otherwise an object with basic/fast/armor keys and optional
 * armata key (default 0) as integers 0-100 whose total is 1-100 enemies.
 */
function custom_map_parse_enemy_counts($raw): array
{
    if ($raw === null) {
        return ['valid' => true, 'counts' => custom_map_default_enemy_counts(), 'error' => null];
    }
    if (!is_array($raw)) {
        return ['valid' => false, 'counts' => null, 'error' => 'enemyCounts must be an object with basic, fast, armor and armata counts'];
    }
    $counts = [];
    $total = 0;
    foreach (CUSTOM_MAP_ENEMY_TYPES as $type) {
        if (!array_key_exists($type, $raw)) {
            if ($type === 'armata') {
                $counts[$type] = 0;
                continue;
            }
            return ['valid' => false, 'counts' => null, 'error' => "enemyCounts.$type is required"];
        }
        $v = $raw[$type];
        if (!is_int($v) && !(is_float($v) && floor($v) === $v)) {
            return ['valid' => false, 'counts' => null, 'error' => "enemyCounts.$type must be an integer 0-100"];
        }
        $v = (int)$v;
        if ($v < 0 || $v > CUSTOM_MAP_ENEMY_COUNT_MAX_TOTAL) {
            return ['valid' => false, 'counts' => null, 'error' => "enemyCounts.$type must be 0-100"];
        }
        $counts[$type] = $v;
        $total += $v;
    }
    if ($total < 1 || $total > CUSTOM_MAP_ENEMY_COUNT_MAX_TOTAL) {
        return ['valid' => false, 'counts' => null, 'error' => 'enemyCounts total must be 1-100'];
    }
    return ['valid' => true, 'counts' => $counts, 'error' => null];
}

function custom_map_is_list(array $value): bool
{
    $i = 0;
    foreach ($value as $k => $_) {
        if ($k !== $i++) {
            return false;
        }
    }
    return true;
}

/** Coerces stored bonus_spawns JSON (or null/legacy maps) into sorted [row,col] pairs. */
function custom_map_normalize_bonus_spawns($raw): array
{
    if (is_string($raw) && $raw !== '') {
        $decoded = json_decode($raw, true);
        $raw = is_array($decoded) ? $decoded : null;
    }
    if (!is_array($raw)) {
        return [];
    }
    $seen = [];
    $spawns = [];
    foreach ($raw as $entry) {
        if (!is_array($entry) || count($entry) !== 2 || !array_key_exists(0, $entry) || !array_key_exists(1, $entry)) {
            continue;
        }
        $r = $entry[0];
        $c = $entry[1];
        if (!is_int($r) && !(is_float($r) && floor($r) === $r)) continue;
        if (!is_int($c) && !(is_float($c) && floor($c) === $c)) continue;
        $r = (int)$r;
        $c = (int)$c;
        if ($r < 0 || $r >= CUSTOM_MAP_ROWS || $c < 0 || $c >= CUSTOM_MAP_COLS) continue;
        $key = $r . ',' . $c;
        if (isset($seen[$key])) continue;
        $seen[$key] = true;
        $spawns[] = [$r, $c];
    }
    usort($spawns, static fn(array $a, array $b): int => ($a[0] <=> $b[0]) ?: ($a[1] <=> $b[1]));
    return $spawns;
}

/**
 * Strict upload validation for bonusSpawns: null/omitted -> empty (random drops); otherwise
 * a JSON array of unique [row,col] pairs on empty '.' or ice 'I' map tiles (never on locked
 * spawn tiles). Returns ['valid' => bool, 'spawns' => ?array, 'error' => ?string].
 */
function custom_map_parse_bonus_spawns($raw, array $rows): array
{
    if ($raw === null) {
        return ['valid' => true, 'spawns' => [], 'error' => null];
    }
    if (!is_array($raw) || !custom_map_is_list($raw)) {
        return ['valid' => false, 'spawns' => null, 'error' => 'bonusSpawns must be an array of [row,col] pairs'];
    }
    if (count($raw) > CUSTOM_MAP_ROWS * CUSTOM_MAP_COLS) {
        return ['valid' => false, 'spawns' => null, 'error' => 'bonusSpawns has too many entries'];
    }
    $grid = [];
    foreach (array_values($rows) as $r => $row) {
        $grid[$r] = str_split((string)$row);
    }
    $locked = [];
    foreach (CUSTOM_MAP_SPAWNS as [$r, $c]) {
        $locked[$r . ',' . $c] = true;
    }
    $seen = [];
    $spawns = [];
    foreach ($raw as $entry) {
        if (!is_array($entry) || count($entry) !== 2 || !array_key_exists(0, $entry) || !array_key_exists(1, $entry)) {
            return ['valid' => false, 'spawns' => null, 'error' => 'bonusSpawns entries must be [row,col] integer pairs'];
        }
        $r = $entry[0];
        $c = $entry[1];
        if ((!is_int($r) && !(is_float($r) && floor($r) === $r)) || (!is_int($c) && !(is_float($c) && floor($c) === $c))) {
            return ['valid' => false, 'spawns' => null, 'error' => 'bonusSpawns entries must be [row,col] integer pairs'];
        }
        $r = (int)$r;
        $c = (int)$c;
        if ($r < 0 || $r >= CUSTOM_MAP_ROWS || $c < 0 || $c >= CUSTOM_MAP_COLS) {
            return ['valid' => false, 'spawns' => null, 'error' => 'bonusSpawns entry out of bounds'];
        }
        $key = $r . ',' . $c;
        if (isset($seen[$key])) {
            return ['valid' => false, 'spawns' => null, 'error' => "bonusSpawns has duplicate cell row $r col $c"];
        }
        if (isset($locked[$key])) {
            return ['valid' => false, 'spawns' => null, 'error' => "bonusSpawns cell row $r col $c is a locked spawn tile"];
        }
        $ch = $grid[$r][$c] ?? '';
        if ($ch !== '.' && $ch !== 'I') {
            return ['valid' => false, 'spawns' => null, 'error' => "bonusSpawns cell row $r col $c must be empty '.' or ice 'I'"];
        }
        $seen[$key] = true;
        $spawns[] = [$r, $c];
    }
    usort($spawns, static fn(array $a, array $b): int => ($a[0] <=> $b[0]) ?: ($a[1] <=> $b[1]));
    return ['valid' => true, 'spawns' => $spawns, 'error' => null];
}

/**
 * Validates a 17x13 custom map: allowed tiles, one fixed eagle, empty spawn cells, and every
 * non-steel/eagle cell reachable from all five spawns (bricks can be destroyed; water is
 * passable because Frost turns it into ice). Also requires at least one non-hard neighbor
 * beside the eagle. Returns ['valid' => bool, 'errors' => string[], 'stats' => array].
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
            if ($ch !== 'S' && $ch !== 'E') $nonHard++;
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
                if ($ch === 'S' || $ch === 'E') continue;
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
        if (!in_array($grid[$nr][$nc], ['S', 'E'], true)) {
            $adjacent = true;
            break;
        }
    }
    if (!$adjacent) {
        $errors[] = 'eagle is completely sealed by steel; leave at least one reachable tile beside it';
    }
    return ['valid' => !$errors, 'errors' => array_values(array_unique($errors)), 'stats' => $stats];
}

function custom_map_throttle_named(string $prefix, string $ip, int $limit = 20, int $windowSeconds = 600): bool
{
    $dir = sys_get_temp_dir();
    $file = rtrim($dir, '/\\') . DIRECTORY_SEPARATOR . $prefix . sha1($ip) . '.json';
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

function custom_map_throttle(string $ip, int $limit = 20, int $windowSeconds = 600): bool
{
    return custom_map_throttle_named('bc_custom_map_limit_', $ip, $limit, $windowSeconds);
}

function custom_map_generate_throttle(string $ip, int $limit = 20, int $windowSeconds = 600): bool
{
    return custom_map_throttle_named('bc_custom_gen_limit_', $ip, $limit, $windowSeconds);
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

function custom_map_decode_row(array $row, int $viewerId = 0): array
{
    $rows = $row['map_rows'] ?? $row['rows'] ?? [];
    if (is_string($rows)) {
        $decoded = json_decode($rows, true);
        $rows = is_array($decoded) ? $decoded : [];
    }
    $ownerId = isset($row['user_id']) ? (int)$row['user_id'] : 0;
    return [
        'id' => (int)($row['id'] ?? 0),
        'title' => (string)($row['title'] ?? ''),
        'author' => (string)($row['author'] ?? 'guest'),
        'rows' => array_values(array_map(static fn($r): string => (string)$r, is_array($rows) ? $rows : [])),
        'bonusRates' => custom_map_normalize_bonus_rates($row['bonus_rates'] ?? null),
        'bonusSpawns' => custom_map_normalize_bonus_spawns($row['bonus_spawns'] ?? null),
        'bonusLifetime' => custom_map_normalize_bonus_lifetime($row['bonus_lifetime'] ?? null),
        'enemyCounts' => custom_map_normalize_enemy_counts($row['enemy_counts'] ?? null),
        'mine' => $viewerId > 0 && $ownerId === $viewerId,
        'created_at' => (string)($row['created_at'] ?? ''),
    ];
}

function custom_map_list(int $limit = 24, int $viewerId = 0): array
{
    $limit = max(1, min(50, $limit));
    $stmt = db()->prepare('SELECT id, user_id, title, author, map_rows, bonus_rates, bonus_spawns, bonus_lifetime, enemy_counts, created_at FROM bc_custom_maps ORDER BY id DESC LIMIT ?');
    $stmt->bindValue(1, $limit, PDO::PARAM_INT);
    $stmt->execute();
    $maps = [];
    foreach ($stmt->fetchAll() as $row) {
        $maps[] = custom_map_decode_row($row, $viewerId);
    }
    return $maps;
}

function custom_map_get(int $id, int $viewerId = 0): ?array
{
    $stmt = db()->prepare('SELECT id, user_id, title, author, map_rows, bonus_rates, bonus_spawns, bonus_lifetime, enemy_counts, created_at FROM bc_custom_maps WHERE id = ?');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    return is_array($row) ? custom_map_decode_row($row, $viewerId) : null;
}

/** Deletes a map only when it belongs to the signed-in user. */
function custom_map_delete(int $id, int $userId): bool
{
    if ($id <= 0 || $userId <= 0) {
        return false;
    }
    $stmt = db()->prepare('DELETE FROM bc_custom_maps WHERE id = ? AND user_id = ?');
    $stmt->execute([$id, $userId]);
    return $stmt->rowCount() > 0;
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
    $bonusCheck = custom_map_parse_bonus_rates($in['bonusRates'] ?? null);
    if (!$bonusCheck['valid']) {
        return ['ok' => false, 'status' => 422, 'map' => null, 'error' => (string)$bonusCheck['error']];
    }
    $lifetimeCheck = custom_map_parse_bonus_lifetime($in['bonusLifetime'] ?? null);
    if (!$lifetimeCheck['valid']) {
        return ['ok' => false, 'status' => 422, 'map' => null, 'error' => (string)$lifetimeCheck['error']];
    }
    $enemyCheck = custom_map_parse_enemy_counts($in['enemyCounts'] ?? null);
    if (!$enemyCheck['valid']) {
        return ['ok' => false, 'status' => 422, 'map' => null, 'error' => (string)$enemyCheck['error']];
    }
    $rowsInput = $in['rows'] ?? null;
    $check = custom_map_validate($rowsInput);
    if (!$check['valid']) {
        return ['ok' => false, 'status' => 422, 'map' => null, 'error' => 'map invalid: ' . implode('; ', array_slice($check['errors'], 0, 4))];
    }
    $rows = array_values(array_map(static fn($r): string => (string)$r, $rowsInput));
    $spawnsCheck = custom_map_parse_bonus_spawns($in['bonusSpawns'] ?? null, $rows);
    if (!$spawnsCheck['valid']) {
        return ['ok' => false, 'status' => 422, 'map' => null, 'error' => (string)$spawnsCheck['error']];
    }
    $jsonRows = json_encode($rows, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $jsonRates = json_encode($bonusCheck['rates'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $jsonSpawns = json_encode($spawnsCheck['spawns'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $jsonEnemies = json_encode($enemyCheck['counts'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if ($jsonRows === false || $jsonRates === false || $jsonSpawns === false || $jsonEnemies === false) {
        return ['ok' => false, 'status' => 422, 'map' => null, 'error' => 'map could not be encoded'];
    }
    $userId = is_array($user) ? (int)$user['id'] : null;
    $stmt = db()->prepare('INSERT INTO bc_custom_maps (user_id, author, title, map_rows, bonus_rates, bonus_spawns, bonus_lifetime, enemy_counts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    $stmt->execute([$userId, $author, $title, $jsonRows, $jsonRates, $jsonSpawns, $lifetimeCheck['value'], $jsonEnemies]);
    $id = (int)db()->lastInsertId();
    $map = custom_map_get($id, $userId ?? 0);
    if ($map === null) {
        return ['ok' => false, 'status' => 500, 'map' => null, 'error' => 'map upload failed'];
    }
    return ['ok' => true, 'status' => 201, 'map' => $map, 'error' => null];
}
