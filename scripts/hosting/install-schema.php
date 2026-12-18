<?php
declare(strict_types=1);
// Temporary one-shot installer template.
// scripts/install-hosting.ps1 replaces __TOKEN__ and __MIGRATIONS_B64__ before upload
// and deletes the file from the server when the install finishes or fails.

const TOKEN = '__TOKEN__';

if (!hash_equals(TOKEN, (string)($_GET['t'] ?? ''))) {
    http_response_code(403);
    exit('forbidden');
}
header('Content-Type: application/json');

try {
    if (!is_file(__DIR__ . '/config.php')) {
        throw new RuntimeException('api/config.php is missing');
    }
    require_once __DIR__ . '/src/Db.php';
    $pdo = db();
    $action = (string)($_GET['action'] ?? 'install');

    if ($action === 'install') {
        $migrations = json_decode((string)base64_decode('__MIGRATIONS_B64__', true), true);
        if (!is_array($migrations)) {
            throw new RuntimeException('bad migration bundle');
        }
        $pdo->exec('CREATE TABLE IF NOT EXISTS bc_migrations (name VARCHAR(100) NOT NULL PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
        $applied = [];
        foreach ($migrations as $name => $sqlB64) {
            $check = $pdo->prepare('SELECT 1 FROM bc_migrations WHERE name = ?');
            $check->execute([(string)$name]);
            if ($check->fetchColumn()) {
                continue;
            }
            $sql = (string)base64_decode((string)$sqlB64, true);
            foreach (array_filter(array_map('trim', explode(';', $sql))) as $stmt) {
                $pdo->exec($stmt);
            }
            $pdo->prepare('INSERT IGNORE INTO bc_migrations (name) VALUES (?)')->execute([(string)$name]);
            $applied[] = (string)$name;
        }
        $tables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        echo json_encode(['ok' => true, 'action' => 'install', 'applied' => $applied, 'tables' => $tables]);
    } elseif ($action === 'cleanup') {
        $deletedMaps = 0;
        try {
            $deletedMaps = $pdo->exec("DELETE FROM bc_custom_maps WHERE author LIKE 'smoke\\_%'");
        } catch (Throwable $e) {
            // custom maps table may not exist on an older schema
        }
        $deleted = $pdo->exec("DELETE FROM bc_users WHERE username LIKE 'smoke\\_%'");
        echo json_encode(['ok' => true, 'action' => 'cleanup', 'deleted' => $deleted, 'deleted_maps' => $deletedMaps]);
    } else {
        throw new RuntimeException('unknown action');
    }
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => $e->getMessage()]);
}
