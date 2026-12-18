<?php
declare(strict_types=1);
// Temporary one-shot import for BattleCity users, scores, tokens and migration names.
// scripts/migrate-users.ps1 replaces __TOKEN__ before upload and deletes the file afterwards.
// Accepts the JSON produced by export-data.php, optionally gzip-compressed.

const TOKEN = '__TOKEN__';

if (!hash_equals(TOKEN, (string)($_GET['t'] ?? ''))) {
    http_response_code(403);
    exit('forbidden');
}
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    http_response_code(405);
    exit('post only');
}
header('Content-Type: application/json');

try {
    if (!is_file(__DIR__ . '/config.php')) {
        throw new RuntimeException('api/config.php is missing');
    }
    require_once __DIR__ . '/src/Db.php';
    $pdo = db();

    $raw = file_get_contents('php://input');
    if ($raw === false) {
        throw new RuntimeException('cannot read request body');
    }
    if (stripos((string)($_SERVER['HTTP_CONTENT_ENCODING'] ?? ''), 'gzip') !== false) {
        $decodedGzip = gzdecode($raw);
        if ($decodedGzip === false) {
            throw new RuntimeException('cannot decompress request body');
        }
        $raw = $decodedGzip;
    }
    $data = json_decode($raw, true);
    if (!is_array($data) || !is_array($data['tables'] ?? null)) {
        throw new RuntimeException('bad payload');
    }
    $t = $data['tables'];
    $users = is_array($t['bc_users'] ?? null) ? $t['bc_users'] : [];
    $scores = is_array($t['bc_scores'] ?? null) ? $t['bc_scores'] : [];
    $tokens = is_array($t['bc_tokens'] ?? null) ? $t['bc_tokens'] : [];
    $customMaps = is_array($t['bc_custom_maps'] ?? null) ? $t['bc_custom_maps'] : [];
    $migrations = is_array($t['bc_migrations'] ?? null) ? $t['bc_migrations'] : [];

    $now = date('Y-m-d H:i:s');
    $pdo->beginTransaction();

    // Users: keep existing usernames (update their password hash), otherwise insert with the
    // old id when it is free, and map old ids to the destination ids for scores/tokens.
    $map = [];
    $findUser = $pdo->prepare('SELECT id FROM bc_users WHERE username = ?');
    $updateUser = $pdo->prepare('UPDATE bc_users SET password_hash = ? WHERE id = ?');
    $idTaken = $pdo->prepare('SELECT id FROM bc_users WHERE id = ?');
    $insertWithId = $pdo->prepare('INSERT INTO bc_users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)');
    $insertUser = $pdo->prepare('INSERT INTO bc_users (username, password_hash, created_at) VALUES (?, ?, ?)');
    $usersInserted = 0;
    $usersUpdated = 0;
    foreach ($users as $u) {
        $username = trim((string)($u['username'] ?? ''));
        $hash = (string)($u['password_hash'] ?? '');
        $created = (string)($u['created_at'] ?? '');
        if ($username === '' || $hash === '') {
            continue;
        }
        if ($created === '') {
            $created = $now;
        }
        $oldId = (int)($u['id'] ?? 0);
        $findUser->execute([$username]);
        $existingId = $findUser->fetchColumn();
        if ($existingId !== false) {
            $updateUser->execute([$hash, (int)$existingId]);
            $map[$oldId] = (int)$existingId;
            $usersUpdated++;
            continue;
        }
        $taken = false;
        if ($oldId > 0) {
            $idTaken->execute([$oldId]);
            $taken = $idTaken->fetchColumn() !== false;
        }
        if ($oldId > 0 && !$taken) {
            $insertWithId->execute([$oldId, $username, $hash, $created]);
            $newId = $oldId;
        } else {
            $insertUser->execute([$username, $hash, $created]);
            $newId = (int)$pdo->lastInsertId();
        }
        if ($oldId > 0) {
            $map[$oldId] = $newId;
        }
        $usersInserted++;
    }

    // Scores: copy every old row mapped to the destination user, skipping exact duplicates
    // so the import can be re-run safely.
    $scoresInserted = 0;
    $scoresSkipped = 0;
    $findScore = $pdo->prepare('SELECT 1 FROM bc_scores WHERE user_id = ? AND score = ? AND stage = ? AND kills = ? AND result = ? AND created_at = ?');
    $insertScore = $pdo->prepare('INSERT INTO bc_scores (user_id, score, stage, kills, result, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    foreach ($scores as $s) {
        $oldUserId = (int)($s['user_id'] ?? 0);
        if (!isset($map[$oldUserId])) {
            continue;
        }
        $userId = $map[$oldUserId];
        $row = [
            $userId,
            (int)($s['score'] ?? 0),
            (int)($s['stage'] ?? 1),
            (int)($s['kills'] ?? 0),
            (string)($s['result'] ?? 'gameover'),
            (string)($s['created_at'] ?? ''),
        ];
        if ($row[5] === '') {
            $row[5] = $now;
        }
        $findScore->execute($row);
        if ($findScore->fetchColumn() !== false) {
            $scoresSkipped++;
            continue;
        }
        $insertScore->execute($row);
        $scoresInserted++;
    }

    // Custom maps (map editor uploads): keep author/title/rows/bonus rates and map the uploader
    // user id when that account was migrated, skipping exact duplicates so re-running is safe.
    $customMapsInserted = 0;
    $customMapsSkipped = 0;
    if ($customMaps !== []) {
        $findMap = $pdo->prepare('SELECT 1 FROM bc_custom_maps WHERE author = ? AND title = ? AND CAST(map_rows AS CHAR) = ? AND created_at = ?');
        $insertMap = $pdo->prepare('INSERT INTO bc_custom_maps (user_id, author, title, map_rows, bonus_rates, bonus_spawns, bonus_lifetime, enemy_counts, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
        foreach ($customMaps as $m) {
            $author = trim((string)($m['author'] ?? 'guest'));
            $title = trim((string)($m['title'] ?? ''));
            $rows = $m['map_rows'] ?? ($m['rows'] ?? null);
            if (is_array($rows)) {
                $rows = json_encode(array_values($rows), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
            }
            $rows = (string)$rows;
            $rates = $m['bonus_rates'] ?? ($m['bonusRates'] ?? null);
            if (is_array($rates)) {
                $rates = json_encode($rates, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
            } elseif ($rates === null || $rates === '') {
                $rates = null;
            } else {
                $rates = (string)$rates;
            }
            $spawns = $m['bonus_spawns'] ?? ($m['bonusSpawns'] ?? null);
            if (is_array($spawns)) {
                $spawns = json_encode(array_values($spawns), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
            } elseif ($spawns === null || $spawns === '') {
                $spawns = null;
            } else {
                $spawns = (string)$spawns;
            }
            $enemies = $m['enemy_counts'] ?? ($m['enemyCounts'] ?? null);
            if (is_array($enemies)) {
                $enemies = json_encode($enemies, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
            } elseif ($enemies === null || $enemies === '') {
                $enemies = null;
            } else {
                $enemies = (string)$enemies;
            }
            $lifetime = $m['bonus_lifetime'] ?? ($m['bonusLifetime'] ?? null);
            if (is_numeric($lifetime)) {
                $lifetime = (int)$lifetime;
                if ($lifetime < 1 || $lifetime > 600) {
                    $lifetime = null;
                }
            } elseif ($lifetime === null || $lifetime === '') {
                $lifetime = null;
            } else {
                $lifetime = null;
            }
            $created = (string)($m['created_at'] ?? '');
            if ($title === '' || $rows === '') {
                continue;
            }
            if ($created === '') {
                $created = $now;
            }
            $findMap->execute([$author, $title, $rows, $created]);
            if ($findMap->fetchColumn() !== false) {
                $customMapsSkipped++;
                continue;
            }
            $oldUserId = (int)($m['user_id'] ?? 0);
            $userId = isset($map[$oldUserId]) ? $map[$oldUserId] : null;
            $insertMap->execute([$userId, $author, $title, $rows, $rates, $spawns, $lifetime, $enemies, $created]);
            $customMapsInserted++;
        }
    }

    // Sessions: keep non-expired tokens so signed-in clients stay signed in after the move.
    $tokensInserted = 0;
    $insertToken = $pdo->prepare('INSERT IGNORE INTO bc_tokens (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)');
    foreach ($tokens as $tok) {
        $oldUserId = (int)($tok['user_id'] ?? 0);
        $hash = (string)($tok['token_hash'] ?? '');
        $expires = (string)($tok['expires_at'] ?? '');
        if (!isset($map[$oldUserId]) || $hash === '' || $expires === '' || $expires <= $now) {
            continue;
        }
        $created = (string)($tok['created_at'] ?? '');
        if ($created === '') {
            $created = $now;
        }
        $insertToken->execute([$hash, $map[$oldUserId], $created, $expires]);
        if ($insertToken->rowCount() > 0) {
            $tokensInserted++;
        }
    }

    // Keep the migration bookkeeping in sync when the table exists.
    $migrationsCopied = 0;
    try {
        $insertMigration = $pdo->prepare('INSERT IGNORE INTO bc_migrations (name, applied_at) VALUES (?, ?)');
        foreach ($migrations as $m) {
            $name = trim((string)($m['name'] ?? ''));
            if ($name === '') {
                continue;
            }
            $appliedAt = (string)($m['applied_at'] ?? '');
            if ($appliedAt === '') {
                $appliedAt = $now;
            }
            $insertMigration->execute([$name, $appliedAt]);
            if ($insertMigration->rowCount() > 0) {
                $migrationsCopied++;
            }
        }
    } catch (Throwable $ignored) {
        // bc_migrations is optional for the data move itself.
    }

    $pdo->commit();
    echo json_encode([
        'ok' => true,
        'users_inserted' => $usersInserted,
        'users_updated' => $usersUpdated,
        'scores_inserted' => $scoresInserted,
        'scores_skipped' => $scoresSkipped,
        'tokens_inserted' => $tokensInserted,
        'custom_maps_inserted' => $customMapsInserted,
        'custom_maps_skipped' => $customMapsSkipped,
        'migrations_copied' => $migrationsCopied,
    ]);
} catch (Throwable $e) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => $e->getMessage()]);
}
