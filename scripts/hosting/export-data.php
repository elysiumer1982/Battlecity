<?php
declare(strict_types=1);
// Temporary one-shot export for moving BattleCity users, scores and sessions to a new host.
// scripts/migrate-users.ps1 replaces __TOKEN__ before upload and deletes the file afterwards.

const TOKEN = '__TOKEN__';

if (!hash_equals(TOKEN, (string)($_GET['t'] ?? ''))) {
    http_response_code(403);
    exit('forbidden');
}
header('Content-Type: application/json');
header('Cache-Control: no-store');

try {
    require_once __DIR__ . '/src/Db.php';
    $pdo = db();
    $existing = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
    $has = static fn(string $table): bool => in_array($table, $existing, true);
    $includeTokens = (string)($_GET['tokens'] ?? '1') !== '0';
    $tables = [];

    if ($has('bc_users')) {
        $tables['bc_users'] = $pdo->query('SELECT id, username, password_hash, created_at FROM bc_users ORDER BY id')->fetchAll();
    }
    if ($has('bc_scores')) {
        $tables['bc_scores'] = $pdo->query('SELECT id, user_id, score, stage, kills, result, created_at FROM bc_scores ORDER BY id')->fetchAll();
    }
    if ($includeTokens && $has('bc_tokens')) {
        $tables['bc_tokens'] = $pdo->query('SELECT token_hash, user_id, created_at, expires_at FROM bc_tokens WHERE expires_at > NOW() ORDER BY token_hash')->fetchAll();
    }
    if ($has('bc_custom_maps')) {
        $tables['bc_custom_maps'] = $pdo->query('SELECT id, user_id, author, title, map_rows, bonus_rates, bonus_spawns, bonus_lifetime, enemy_counts, created_at FROM bc_custom_maps ORDER BY id')->fetchAll();
    }
    if ($has('bc_migrations')) {
        $tables['bc_migrations'] = $pdo->query('SELECT name, applied_at FROM bc_migrations ORDER BY name')->fetchAll();
    }

    echo json_encode(['ok' => true, 'exported_at' => gmdate('c'), 'tables' => $tables], JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => $e->getMessage()]);
}
