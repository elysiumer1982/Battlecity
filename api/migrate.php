<?php
declare(strict_types=1);

// CLI only: php api/migrate.php
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/src/Db.php';

$pdo = db();
$pdo->exec('CREATE TABLE IF NOT EXISTS bc_migrations (
    name VARCHAR(100) NOT NULL PRIMARY KEY,
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');

$files = glob(__DIR__ . '/../db/migrations/*.sql') ?: [];
sort($files);
foreach ($files as $file) {
    $name = basename($file);
    $check = $pdo->prepare('SELECT 1 FROM bc_migrations WHERE name = ?');
    $check->execute([$name]);
    if ($check->fetchColumn()) {
        echo "skip  $name\n";
        continue;
    }
    // migration files contain no semicolons inside statements
    foreach (array_filter(array_map('trim', explode(';', file_get_contents($file)))) as $sql) {
        $pdo->exec($sql);
    }
    $pdo->prepare('INSERT INTO bc_migrations (name) VALUES (?)')->execute([$name]);
    echo "apply $name\n";
}
echo "done\n";
