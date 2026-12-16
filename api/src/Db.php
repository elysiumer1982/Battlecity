<?php
declare(strict_types=1);

function app_config(): array
{
    static $config = null;
    if ($config === null) {
        $file = __DIR__ . '/../config.php';
        if (!is_file($file)) {
            throw new RuntimeException('api/config.php is missing; copy api/config.example.php and fill it in');
        }
        $config = require $file;
    }
    return $config;
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $c = app_config()['db'];
        $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $c['host'], $c['port'], $c['name']);
        $pdo = new PDO($dsn, $c['user'], $c['pass'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    }
    return $pdo;
}

// Records one survival-map generation for Grafana metrics. Never throws: telemetry must not
// break map generation (for example if the migration has not been applied yet).
function record_map_run(array $meta, int $latencyMs): void
{
    try {
        $source = ($meta['source'] ?? '') === 'ai' ? 'ai' : 'fallback';
        $provider = isset($meta['provider']) && is_string($meta['provider']) && $meta['provider'] !== ''
            ? substr($meta['provider'], 0, 64)
            : null;
        $model = isset($meta['model']) && is_string($meta['model']) && $meta['model'] !== ''
            ? substr($meta['model'], 0, 100)
            : null;
        $attempts = max(0, (int)($meta['attempts'] ?? 0));
        $errors = is_array($meta['errors'] ?? null) ? count($meta['errors']) : 0;
        $stmt = db()->prepare(
            'INSERT INTO bc_map_runs (source, provider, model, attempts, latency_ms, error_count)
             VALUES (?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([$source, $provider, $model, $attempts, max(0, $latencyMs), $errors]);
    } catch (Throwable $e) {
        error_log('battlecity metrics map_run: ' . $e->getMessage());
    }
}
