<?php
declare(strict_types=1);

// Per-request AI model monitoring for BattleCity: records cost/tokens/latency/errors/retries
// for every model call, tool calls from the MCP endpoint, and exposes period summaries,
// email reports and immediate budget/error-spike alerts.

require_once __DIR__ . '/Db.php';
require_once __DIR__ . '/Host.php';

const MONITOR_VERSION = '1.0';

function monitor_trunc(?string $value, int $limit): ?string
{
    if ($value === null) {
        return null;
    }
    $value = trim($value);
    if ($value === '') {
        return null;
    }
    if (function_exists('mb_substr')) {
        return mb_substr($value, 0, $limit, 'UTF-8');
    }
    return substr($value, 0, $limit);
}

function monitor_config(): array
{
    $raw = app_config()['monitoring'] ?? [];
    if (!is_array($raw)) {
        $raw = [];
    }
    $defaults = [
        'token' => '',
        'budget_usd' => 60.0,
        'currency' => 'USD',
        'timezone' => 'UTC',
        'default_pricing' => ['prompt_per_million' => 0.0, 'completion_per_million' => 0.0],
        'pricing' => [],
        'email' => [
            'to' => '',
            'from' => 'BattleCity Monitor <noreply@co542363.tw1.ru>',
            // auto: use smtp when configured, otherwise relay, otherwise PHP mail()
            'provider' => 'auto',
            'smtp' => [
                'host' => '',
                'port' => 587,
                'username' => '',
                'password' => '',
                'encryption' => 'tls',
                'timeout' => 10,
            ],
            'relay' => [
                // Resend API, FormSubmit (formsubmit.co/ajax/<to>) or a custom JSON relay URL.
                'type' => 'resend',
                'url' => '',
                'token' => '',
            ],
        ],
        'alerts' => [
            'enabled' => true,
            'error_window_minutes' => 60,
            'error_min_requests' => 2,
            'error_rate_threshold' => 0.5,
            'error_cooldown_minutes' => 60,
            'budget_cooldown_minutes' => 1440,
        ],
    ];
    $cfg = array_replace_recursive($defaults, $raw);
    $cfg['token'] = trim((string)($cfg['token'] ?? ''));
    $cfg['budget_usd'] = max(0.0, (float)($cfg['budget_usd'] ?? 60.0));
    $cfg['currency'] = trim((string)($cfg['currency'] ?? 'USD')) ?: 'USD';
    $cfg['timezone'] = trim((string)($cfg['timezone'] ?? 'UTC')) ?: 'UTC';
    return $cfg;
}

function monitor_pricing_for(string $provider, string $model): array
{
    $cfg = monitor_config();
    $pricing = is_array($cfg['pricing'] ?? null) ? $cfg['pricing'] : [];
    $candidates = [$model, $provider . '/' . $model, $provider, '*'];
    $spec = null;
    foreach ($candidates as $key) {
        if (isset($pricing[$key])) {
            $spec = $pricing[$key];
            break;
        }
    }
    if (!is_array($spec)) {
        $spec = is_array($cfg['default_pricing'] ?? null) ? $cfg['default_pricing'] : [];
    }
    $prompt = $spec['prompt_per_million'] ?? $spec['prompt'] ?? 0.0;
    $completion = $spec['completion_per_million'] ?? $spec['completion'] ?? 0.0;
    return [max(0.0, (float)$prompt), max(0.0, (float)$completion)];
}

function monitor_calculate_cost(string $provider, string $model, int $promptTokens, int $completionTokens): float
{
    [$promptRate, $completionRate] = monitor_pricing_for($provider, $model);
    $cost = ($promptTokens * $promptRate + $completionTokens * $completionRate) / 1000000.0;
    return round($cost, 6);
}

function monitor_record_model_request(array $row): void
{
    try {
        $provider = monitor_trunc((string)($row['provider'] ?? ''), 64) ?? '';
        $model = monitor_trunc((string)($row['model'] ?? ''), 100) ?? '';
        $status = (($row['status'] ?? 'ok') === 'error') ? 'error' : 'ok';
        $prompt = max(0, (int)($row['prompt_tokens'] ?? 0));
        $completion = max(0, (int)($row['completion_tokens'] ?? 0));
        $total = max(0, (int)($row['total_tokens'] ?? ($prompt + $completion)));
        $reasoning = max(0, (int)($row['reasoning_tokens'] ?? 0));
        $cost = isset($row['cost_usd'])
            ? round(max(0.0, (float)$row['cost_usd']), 6)
            : monitor_calculate_cost($provider, $model, $prompt, $completion);
        $httpStatus = isset($row['http_status']) && (int)$row['http_status'] > 0 ? (int)$row['http_status'] : null;
        $transport = trim((string)($row['transport'] ?? 'api'));
        if (!in_array($transport, ['api', 'mcp', 'cli'], true)) {
            $transport = 'api';
        }
        $attemptNo = isset($row['attempt_no']) && (int)$row['attempt_no'] > 0 ? (int)$row['attempt_no'] : 1;
        $stmt = db()->prepare(
            'INSERT INTO bc_model_requests
             (request_group, transport, provider, model, attempt_no, provider_attempt, is_retry, status,
              error_type, error_message, http_status, duration_ms, prompt_tokens, completion_tokens,
              total_tokens, reasoning_tokens, cost_usd, finish_reason)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            substr((string)($row['request_group'] ?? ''), 0, 32),
            $transport,
            $provider !== '' ? $provider : null,
            $model !== '' ? $model : null,
            $attemptNo,
            isset($row['provider_attempt']) && (int)$row['provider_attempt'] > 0 ? (int)$row['provider_attempt'] : 1,
            !empty($row['is_retry']) ? 1 : 0,
            $status,
            monitor_trunc(isset($row['error_type']) ? (string)$row['error_type'] : null, 64),
            monitor_trunc(isset($row['error_message']) ? (string)$row['error_message'] : null, 500),
            $httpStatus,
            max(0, (int)($row['duration_ms'] ?? 0)),
            $prompt,
            $completion,
            $total,
            $reasoning,
            $cost,
            monitor_trunc(isset($row['finish_reason']) ? (string)$row['finish_reason'] : null, 32),
        ]);
    } catch (Throwable $e) {
        error_log('battlecity monitor record_model_request: ' . $e->getMessage());
        return;
    }
    // Immediate alerts: check on every recorded model request; failures are swallowed.
    try {
        monitor_check_alerts(false, false);
    } catch (Throwable $e) {
        error_log('battlecity monitor alerts: ' . $e->getMessage());
    }
}

function monitor_record_tool_call(string $tool, bool $ok, int $durationMs, ?string $error = null, string $transport = 'mcp'): void
{
    try {
        $stmt = db()->prepare(
            'INSERT INTO bc_tool_calls (tool, transport, ok, duration_ms, error_message) VALUES (?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            monitor_trunc($tool !== '' ? $tool : 'unknown', 64),
            $transport,
            $ok ? 1 : 0,
            max(0, $durationMs),
            $ok ? null : monitor_trunc($error, 500),
        ]);
    } catch (Throwable $e) {
        error_log('battlecity monitor record_tool_call: ' . $e->getMessage());
    }
}

function monitor_auth_ok(array $cfg): bool
{
    $expected = trim((string)($cfg['monitoring']['token'] ?? ''));
    if ($expected === '') {
        return false;
    }
    $header = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? '');
    $token = '';
    if (preg_match('/^Bearer\s+(\S+)$/i', $header, $m)) {
        $token = $m[1];
    }
    if ($token === '') {
        $token = (string)($_SERVER['HTTP_X_MONITOR_TOKEN'] ?? '');
    }
    return $token !== '' && hash_equals($expected, $token);
}

function monitor_parse_time($value): ?int
{
    if ($value === null || $value === '') {
        return null;
    }
    if (is_int($value) || (is_string($value) && preg_match('/^\d{9,11}$/', trim($value)))) {
        $ts = (int)$value;
        return $ts > 0 ? $ts : null;
    }
    $text = trim((string)$value);
    if ($text === '') {
        return null;
    }
    try {
        $dt = new DateTimeImmutable($text, new DateTimeZone('UTC'));
        return $dt->getTimestamp();
    } catch (Throwable $e) {
        return null;
    }
}

function monitor_period_bounds(?string $period = '24h', ?string $from = null, ?string $to = null): array
{
    $now = time();
    $fromTs = monitor_parse_time($from);
    $toTs = monitor_parse_time($to);
    if ($fromTs !== null || $toTs !== null) {
        $toTs = $toTs ?? $now;
        $fromTs = $fromTs ?? ($toTs - 86400);
        if ($fromTs > $toTs) {
            [$fromTs, $toTs] = [$toTs, $fromTs];
        }
        $name = 'custom';
    } else {
        $key = strtolower(trim((string)($period ?? '24h')));
        if ($key === '') {
            $key = '24h';
        }
        switch ($key) {
            case 'today':
                $fromTs = gmmktime(0, 0, 0, (int)gmdate('n', $now), (int)gmdate('j', $now), (int)gmdate('Y', $now));
                $toTs = $now;
                $name = 'today';
                break;
            case 'week':
            case '7d':
                $fromTs = $now - 7 * 86400;
                $toTs = $now;
                $name = $key === 'week' ? 'week' : '7d';
                break;
            case '30d':
                $fromTs = $now - 30 * 86400;
                $toTs = $now;
                $name = '30d';
                break;
            case 'month':
                $fromTs = gmmktime(0, 0, 0, (int)gmdate('n', $now), 1, (int)gmdate('Y', $now));
                $toTs = $now;
                $name = 'month';
                break;
            case 'all':
                $fromTs = 0;
                $toTs = $now;
                $name = 'all';
                break;
            case '24h':
            default:
                $fromTs = $now - 86400;
                $toTs = $now;
                $name = '24h';
                break;
        }
    }
    return [
        'name' => $name,
        'from_ts' => $fromTs,
        'to_ts' => $toTs,
        'from_utc' => gmdate('Y-m-d H:i:s', $fromTs) . ' UTC',
        'to_utc' => gmdate('Y-m-d H:i:s', $toTs) . ' UTC',
    ];
}

function monitor_iso_from_ts(int $ts): string
{
    return gmdate('Y-m-d\TH:i:s\Z', $ts);
}

function monitor_summary(?string $period = '24h', ?string $from = null, ?string $to = null): array
{
    $pdo = db();
    $bounds = monitor_period_bounds($period, $from, $to);
    $fromTs = $bounds['from_ts'];
    $toTs = $bounds['to_ts'];
    $rangeSql = 'created_at >= FROM_UNIXTIME(?) AND created_at <= FROM_UNIXTIME(?)';
    $rangeArgs = [$fromTs, $toTs];

    $totalsStmt = $pdo->prepare(
        "SELECT COUNT(*) AS total_requests,
                COALESCE(SUM(status = 'ok'), 0) AS ok_requests,
                COALESCE(SUM(status = 'error'), 0) AS error_requests,
                COALESCE(SUM(is_retry = 1), 0) AS retries,
                COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
                COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
                COALESCE(SUM(total_tokens), 0) AS total_tokens,
                COALESCE(SUM(reasoning_tokens), 0) AS reasoning_tokens,
                COALESCE(SUM(cost_usd), 0) AS cost_usd,
                COALESCE(AVG(duration_ms), 0) AS avg_duration_ms,
                COALESCE(MAX(duration_ms), 0) AS max_duration_ms
         FROM bc_model_requests WHERE $rangeSql"
    );
    $totalsStmt->execute($rangeArgs);
    $t = $totalsStmt->fetch() ?: [];
    $totalRequests = (int)($t['total_requests'] ?? 0);
    $errors = (int)($t['error_requests'] ?? 0);
    $retries = (int)($t['retries'] ?? 0);

    $toolStmt = $pdo->prepare(
        "SELECT COUNT(*) AS calls, COALESCE(SUM(ok = 0), 0) AS errors,
                COALESCE(AVG(duration_ms), 0) AS avg_duration_ms
         FROM bc_tool_calls WHERE $rangeSql"
    );
    $toolStmt->execute($rangeArgs);
    $toolTotals = $toolStmt->fetch() ?: [];

    $toolRowsStmt = $pdo->prepare(
        "SELECT tool, COUNT(*) AS calls, COALESCE(SUM(ok = 0), 0) AS errors,
                COALESCE(AVG(duration_ms), 0) AS avg_duration_ms,
                COALESCE(MAX(duration_ms), 0) AS max_duration_ms
         FROM bc_tool_calls WHERE $rangeSql GROUP BY tool ORDER BY calls DESC, tool ASC"
    );
    $toolRowsStmt->execute($rangeArgs);
    $tools = [];
    foreach ($toolRowsStmt->fetchAll() as $row) {
        $tools[] = [
            'tool' => (string)$row['tool'],
            'calls' => (int)$row['calls'],
            'errors' => (int)$row['errors'],
            'avg_duration_ms' => round((float)$row['avg_duration_ms'], 1),
            'max_duration_ms' => (int)$row['max_duration_ms'],
        ];
    }

    $providersStmt = $pdo->prepare(
        "SELECT COALESCE(provider, '') AS provider, COUNT(*) AS requests,
                COALESCE(SUM(status = 'error'), 0) AS errors,
                COALESCE(SUM(is_retry = 1), 0) AS retries,
                COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
                COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
                COALESCE(SUM(total_tokens), 0) AS total_tokens,
                COALESCE(SUM(cost_usd), 0) AS cost_usd,
                COALESCE(AVG(duration_ms), 0) AS avg_duration_ms
         FROM bc_model_requests WHERE $rangeSql
         GROUP BY COALESCE(provider, '') ORDER BY cost_usd DESC, requests DESC"
    );
    $providersStmt->execute($rangeArgs);
    $byProvider = [];
    foreach ($providersStmt->fetchAll() as $row) {
        $byProvider[] = [
            'provider' => (string)$row['provider'],
            'requests' => (int)$row['requests'],
            'errors' => (int)$row['errors'],
            'retries' => (int)$row['retries'],
            'prompt_tokens' => (int)$row['prompt_tokens'],
            'completion_tokens' => (int)$row['completion_tokens'],
            'total_tokens' => (int)$row['total_tokens'],
            'cost_usd' => round((float)$row['cost_usd'], 6),
            'avg_duration_ms' => round((float)$row['avg_duration_ms'], 1),
        ];
    }

    $modelsStmt = $pdo->prepare(
        "SELECT COALESCE(provider, '') AS provider, COALESCE(model, '') AS model,
                COUNT(*) AS requests, COALESCE(SUM(status = 'error'), 0) AS errors,
                COALESCE(SUM(is_retry = 1), 0) AS retries,
                COALESCE(SUM(total_tokens), 0) AS total_tokens,
                COALESCE(SUM(cost_usd), 0) AS cost_usd,
                COALESCE(AVG(duration_ms), 0) AS avg_duration_ms
         FROM bc_model_requests WHERE $rangeSql
         GROUP BY COALESCE(provider, ''), COALESCE(model, '')
         ORDER BY cost_usd DESC, requests DESC"
    );
    $modelsStmt->execute($rangeArgs);
    $byModel = [];
    foreach ($modelsStmt->fetchAll() as $row) {
        $byModel[] = [
            'provider' => (string)$row['provider'],
            'model' => (string)$row['model'],
            'requests' => (int)$row['requests'],
            'errors' => (int)$row['errors'],
            'retries' => (int)$row['retries'],
            'total_tokens' => (int)$row['total_tokens'],
            'cost_usd' => round((float)$row['cost_usd'], 6),
            'avg_duration_ms' => round((float)$row['avg_duration_ms'], 1),
        ];
    }

    $errorsByTypeStmt = $pdo->prepare(
        "SELECT COALESCE(error_type, 'unknown') AS error_type, COUNT(*) AS count
         FROM bc_model_requests WHERE status = 'error' AND $rangeSql
         GROUP BY COALESCE(error_type, 'unknown') ORDER BY count DESC"
    );
    $errorsByTypeStmt->execute($rangeArgs);
    $errorsByType = [];
    foreach ($errorsByTypeStmt->fetchAll() as $row) {
        $errorsByType[] = ['error_type' => (string)$row['error_type'], 'count' => (int)$row['count']];
    }

    $detailCols = 'id, UNIX_TIMESTAMP(created_at) AS created_ts, request_group, transport, provider, model,
                   attempt_no, provider_attempt, is_retry, status, error_type, error_message, http_status,
                   duration_ms, prompt_tokens, completion_tokens, total_tokens, reasoning_tokens, cost_usd,
                   finish_reason';
    $formatDetail = static function (array $row): array {
        return [
            'id' => (int)$row['id'],
            'created_at' => gmdate('c', (int)$row['created_ts']),
            'request_group' => (string)$row['request_group'],
            'transport' => (string)$row['transport'],
            'provider' => (string)($row['provider'] ?? ''),
            'model' => (string)($row['model'] ?? ''),
            'attempt_no' => (int)$row['attempt_no'],
            'provider_attempt' => (int)$row['provider_attempt'],
            'is_retry' => (bool)$row['is_retry'],
            'status' => (string)$row['status'],
            'error_type' => $row['error_type'] !== null ? (string)$row['error_type'] : null,
            'error_message' => $row['error_message'] !== null ? (string)$row['error_message'] : null,
            'http_status' => $row['http_status'] !== null ? (int)$row['http_status'] : null,
            'duration_ms' => (int)$row['duration_ms'],
            'prompt_tokens' => (int)$row['prompt_tokens'],
            'completion_tokens' => (int)$row['completion_tokens'],
            'total_tokens' => (int)$row['total_tokens'],
            'reasoning_tokens' => (int)$row['reasoning_tokens'],
            'cost_usd' => round((float)$row['cost_usd'], 6),
            'finish_reason' => $row['finish_reason'] !== null ? (string)$row['finish_reason'] : null,
        ];
    };

    $expensiveStmt = $pdo->prepare(
        "SELECT $detailCols FROM bc_model_requests WHERE $rangeSql
         ORDER BY cost_usd DESC, total_tokens DESC, duration_ms DESC, id DESC LIMIT 10"
    );
    $expensiveStmt->execute($rangeArgs);
    $topExpensive = array_map($formatDetail, $expensiveStmt->fetchAll());

    $slowestStmt = $pdo->prepare(
        "SELECT $detailCols FROM bc_model_requests WHERE $rangeSql
         ORDER BY duration_ms DESC, cost_usd DESC, id DESC LIMIT 10"
    );
    $slowestStmt->execute($rangeArgs);
    $topSlowest = array_map($formatDetail, $slowestStmt->fetchAll());

    $recentErrorsStmt = $pdo->prepare(
        "SELECT $detailCols FROM bc_model_requests WHERE status = 'error' AND $rangeSql
         ORDER BY created_at DESC, id DESC LIMIT 10"
    );
    $recentErrorsStmt->execute($rangeArgs);
    $recentErrors = array_map($formatDetail, $recentErrorsStmt->fetchAll());

    // Monthly budget window (UTC calendar month).
    $now = time();
    $monthFrom = gmmktime(0, 0, 0, (int)gmdate('n', $now), 1, (int)gmdate('Y', $now));
    $monthStmt = $pdo->prepare(
        "SELECT COUNT(*) AS requests, COALESCE(SUM(cost_usd), 0) AS cost_usd,
                COALESCE(SUM(total_tokens), 0) AS total_tokens,
                COALESCE(SUM(status = 'error'), 0) AS errors
         FROM bc_model_requests WHERE created_at >= FROM_UNIXTIME(?) AND created_at <= FROM_UNIXTIME(?)"
    );
    $monthStmt->execute([$monthFrom, $now]);
    $month = $monthStmt->fetch() ?: [];
    $cfg = monitor_config();
    $budgetUsd = (float)$cfg['budget_usd'];
    $monthSpent = round((float)($month['cost_usd'] ?? 0), 6);
    $budgetRemaining = round($budgetUsd - $monthSpent, 6);
    $budgetUsedPct = $budgetUsd > 0 ? round($monthSpent / $budgetUsd * 100, 2) : 0.0;

    return [
        'generated_at' => gmdate('c'),
        'service' => ['ok' => true, 'db_up' => true],
        'host' => host_metrics(),
        'period' => [
            'name' => $bounds['name'],
            'from' => monitor_iso_from_ts($fromTs),
            'to' => monitor_iso_from_ts($toTs),
            'from_ts' => $fromTs,
            'to_ts' => $toTs,
            'from_utc' => $bounds['from_utc'],
            'to_utc' => $bounds['to_utc'],
        ],
        'totals' => [
            'requests' => $totalRequests,
            'ok' => (int)($t['ok_requests'] ?? 0),
            'errors' => $errors,
            'error_rate' => $totalRequests > 0 ? round($errors / $totalRequests, 4) : 0.0,
            'retries' => $retries,
            'retry_rate' => $totalRequests > 0 ? round($retries / $totalRequests, 4) : 0.0,
            'prompt_tokens' => (int)($t['prompt_tokens'] ?? 0),
            'completion_tokens' => (int)($t['completion_tokens'] ?? 0),
            'total_tokens' => (int)($t['total_tokens'] ?? 0),
            'reasoning_tokens' => (int)($t['reasoning_tokens'] ?? 0),
            'cost_usd' => round((float)($t['cost_usd'] ?? 0), 6),
            'avg_duration_ms' => round((float)($t['avg_duration_ms'] ?? 0), 1),
            'max_duration_ms' => (int)($t['max_duration_ms'] ?? 0),
            'tool_calls' => (int)($toolTotals['calls'] ?? 0),
            'tool_errors' => (int)($toolTotals['errors'] ?? 0),
            'tool_avg_duration_ms' => round((float)($toolTotals['avg_duration_ms'] ?? 0), 1),
        ],
        'budget' => [
            'currency' => $cfg['currency'],
            'monthly_budget_usd' => $budgetUsd,
            'period' => gmdate('Y-m', $now),
            'spent_usd' => $monthSpent,
            'remaining_usd' => $budgetRemaining,
            'used_pct' => $budgetUsedPct,
            'exceeded' => $budgetUsd > 0 && $monthSpent > $budgetUsd,
            'month_requests' => (int)($month['requests'] ?? 0),
            'month_total_tokens' => (int)($month['total_tokens'] ?? 0),
            'month_errors' => (int)($month['errors'] ?? 0),
        ],
        'by_provider' => $byProvider,
        'by_model' => $byModel,
        'errors_by_type' => $errorsByType,
        'tool_calls' => $tools,
        'top_expensive' => $topExpensive,
        'top_slowest' => $topSlowest,
        'recent_errors' => $recentErrors,
    ];
}

function monitor_format_request_line(array $row, bool $withCost = false): string
{
    $parts = [
        '#' . $row['id'],
        $row['created_at'],
        trim(($row['provider'] ?: '?') . '/' . ($row['model'] ?: '?')),
        'attempt ' . $row['attempt_no'] . ($row['is_retry'] ? ' (retry)' : ''),
    ];
    if ($withCost) {
        $parts[] = '$' . number_format((float)$row['cost_usd'], 6);
        $parts[] = $row['total_tokens'] . ' tok';
        $parts[] = $row['duration_ms'] . ' ms';
    } else {
        $parts[] = $row['duration_ms'] . ' ms';
        $parts[] = $row['total_tokens'] . ' tok';
        $parts[] = '$' . number_format((float)$row['cost_usd'], 6);
    }
    if ($row['status'] === 'error') {
        $parts[] = 'ERROR ' . ($row['error_type'] ?: 'error') . ($row['http_status'] ? ' HTTP ' . $row['http_status'] : '');
    }
    return implode(' | ', $parts);
}

function monitor_report_text(array $summary): string
{
    $period = $summary['period'] ?? [];
    $totals = $summary['totals'] ?? [];
    $budget = $summary['budget'] ?? [];
    $lines = [];
    $lines[] = 'BattleCity — мониторинг AI-запросов';
    $lines[] = 'Период: ' . ($period['from_utc'] ?? '?') . ' — ' . ($period['to_utc'] ?? '?') . ' (' . ($period['name'] ?? '?') . ')';
    $lines[] = '';
    $lines[] = 'Запросы к модели:';
    $lines[] = '- всего: ' . (int)($totals['requests'] ?? 0)
        . ', успешно: ' . (int)($totals['ok'] ?? 0)
        . ', ошибок: ' . (int)($totals['errors'] ?? 0)
        . ', доля ошибок: ' . number_format(((float)($totals['error_rate'] ?? 0)) * 100, 1) . '%';
    $lines[] = '- повторных запросов (retries): ' . (int)($totals['retries'] ?? 0)
        . ' (' . number_format(((float)($totals['retry_rate'] ?? 0)) * 100, 1) . '%)';
    $lines[] = '- токены: prompt ' . (int)($totals['prompt_tokens'] ?? 0)
        . ', completion ' . (int)($totals['completion_tokens'] ?? 0)
        . ', всего ' . (int)($totals['total_tokens'] ?? 0)
        . ', reasoning ' . (int)($totals['reasoning_tokens'] ?? 0);
    $lines[] = '- среднее время ответа: ' . number_format((float)($totals['avg_duration_ms'] ?? 0), 1)
        . ' ms, максимум: ' . (int)($totals['max_duration_ms'] ?? 0) . ' ms';
    $lines[] = '- вызовы инструментов: ' . (int)($totals['tool_calls'] ?? 0)
        . ', ошибок инструментов: ' . (int)($totals['tool_errors'] ?? 0);
    $lines[] = '';
    $lines[] = 'Расход и бюджет (оценка по настроенным ценам):';
    $lines[] = '- расход за период: $' . number_format((float)($totals['cost_usd'] ?? 0), 6);
    $lines[] = '- бюджет на месяц ' . ($budget['period'] ?? '') . ': $' . number_format((float)($budget['spent_usd'] ?? 0), 6)
        . ' из $' . number_format((float)($budget['monthly_budget_usd'] ?? 0), 2)
        . ' (' . number_format((float)($budget['used_pct'] ?? 0), 1) . '%'
        . (!empty($budget['exceeded']) ? ', ПРЕВЫШЕН' : '')
        . ')';
    $lines[] = '- остаток бюджета: $' . number_format((float)($budget['remaining_usd'] ?? 0), 6);

    $providers = is_array($summary['by_provider'] ?? null) ? $summary['by_provider'] : [];
    if ($providers !== []) {
        $lines[] = '';
        $lines[] = 'По провайдерам:';
        foreach ($providers as $p) {
            $lines[] = '- ' . ($p['provider'] !== '' ? $p['provider'] : '(none)')
                . ': запросов ' . $p['requests']
                . ', ошибок ' . $p['errors']
                . ', retries ' . $p['retries']
                . ', токенов ' . $p['total_tokens']
                . ', $' . number_format((float)$p['cost_usd'], 6)
                . ', avg ' . number_format((float)$p['avg_duration_ms'], 1) . ' ms';
        }
    }

    $tools = is_array($summary['tool_calls'] ?? null) ? $summary['tool_calls'] : [];
    if ($tools !== []) {
        $lines[] = '';
        $lines[] = 'Инструменты (MCP):';
        foreach ($tools as $tool) {
            $lines[] = '- ' . $tool['tool'] . ': ' . $tool['calls'] . ' вызов(ов), ошибок ' . $tool['errors']
                . ', avg ' . number_format((float)$tool['avg_duration_ms'], 1) . ' ms';
        }
    }

    $slowest = is_array($summary['top_slowest'] ?? null) ? $summary['top_slowest'] : [];
    if ($slowest !== []) {
        $lines[] = '';
        $lines[] = 'Самые медленные запросы:';
        foreach (array_slice($slowest, 0, 3) as $row) {
            $lines[] = '- ' . monitor_format_request_line($row, false);
        }
    }
    $expensive = is_array($summary['top_expensive'] ?? null) ? $summary['top_expensive'] : [];
    if ($expensive !== []) {
        $lines[] = '';
        $lines[] = 'Самые дорогие запросы:';
        foreach (array_slice($expensive, 0, 3) as $row) {
            $lines[] = '- ' . monitor_format_request_line($row, true);
        }
    }
    $errors = is_array($summary['recent_errors'] ?? null) ? $summary['recent_errors'] : [];
    if ($errors !== []) {
        $lines[] = '';
        $lines[] = 'Последние ошибки:';
        foreach (array_slice($errors, 0, 3) as $row) {
            $lines[] = '- ' . monitor_format_request_line($row, false)
                . ($row['error_message'] ? ' | ' . monitor_trunc((string)$row['error_message'], 180) : '');
        }
    }
    $lines[] = '';
    $lines[] = 'Сформировано: ' . gmdate('Y-m-d H:i:s') . ' UTC. API: /api/monitoring?action=summary';
    return implode("\n", $lines);
}

function monitor_log_notification(string $kind, string $subject, string $recipient, string $body, bool $ok, ?string $error): ?int
{
    try {
        $stmt = db()->prepare(
            'INSERT INTO bc_monitor_notifications (kind, subject, recipient, body, ok, error_message)
             VALUES (?, ?, ?, ?, ?, ?)'
        );
        $stmt->execute([
            monitor_trunc($kind, 16) ?? 'report',
            monitor_trunc($subject, 255) ?? '',
            monitor_trunc($recipient, 255) ?? '',
            $body,
            $ok ? 1 : 0,
            monitor_trunc($error, 500),
        ]);
        return (int)db()->lastInsertId();
    } catch (Throwable $e) {
        error_log('battlecity monitor log_notification: ' . $e->getMessage());
        return null;
    }
}

function monitor_email_address(string $value): string
{
    $value = trim($value);
    if (preg_match('/<([^<>]+)>/', $value, $m)) {
        return trim($m[1]);
    }
    return $value;
}

function monitor_smtp_expect($fp, array $codes, string $step): array
{
    $lines = [];
    $code = 0;
    while (($line = fgets($fp, 515)) !== false) {
        $lines[] = rtrim($line, "\r\n");
        $code = (int)substr($line, 0, 3);
        if (strlen($line) < 4 || $line[3] !== '-') {
            break;
        }
    }
    $reply = implode(' ', $lines);
    return ['ok' => in_array($code, $codes, true), 'code' => $code, 'reply' => $reply, 'step' => $step];
}

function monitor_smtp_cmd($fp, string $command, array $codes, string $step): array
{
    fwrite($fp, $command . "\r\n");
    return monitor_smtp_expect($fp, $codes, $step);
}

function monitor_smtp_send(string $to, string $fromHeader, string $subject, string $body, array $smtpCfg): array
{
    $host = trim((string)($smtpCfg['host'] ?? ''));
    if ($host === '') {
        return ['ok' => false, 'error' => 'monitoring.email.smtp.host is not configured'];
    }
    $enc = strtolower(trim((string)($smtpCfg['encryption'] ?? 'tls')));
    if (!in_array($enc, ['tls', 'ssl', 'none'], true)) {
        $enc = 'tls';
    }
    $port = (int)($smtpCfg['port'] ?? ($enc === 'ssl' ? 465 : 587));
    $timeout = max(3, (int)($smtpCfg['timeout'] ?? 10));
    $username = (string)($smtpCfg['username'] ?? '');
    $password = (string)($smtpCfg['password'] ?? '');
    $fromAddr = monitor_email_address($fromHeader);

    $remote = ($enc === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port;
    $context = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'allow_self_signed' => false]]);
    $errno = 0;
    $errstr = '';
    $fp = @stream_socket_client($remote, $errno, $errstr, $timeout, STREAM_CLIENT_CONNECT, $context);
    if (!$fp) {
        return ['ok' => false, 'error' => "SMTP connect failed: $errstr ($errno)"];
    }
    stream_set_timeout($fp, $timeout);
    $last = '';
    try {
        $r = monitor_smtp_expect($fp, [220], 'greeting');
        if (!$r['ok']) {
            return ['ok' => false, 'error' => 'SMTP ' . $r['step'] . ': ' . $r['reply']];
        }
        $ehloHost = gethostname() ?: 'localhost';
        $r = monitor_smtp_cmd($fp, 'EHLO ' . $ehloHost, [250], 'EHLO');
        if (!$r['ok']) {
            return ['ok' => false, 'error' => 'SMTP ' . $r['step'] . ': ' . $r['reply']];
        }
        if ($enc === 'tls') {
            $r = monitor_smtp_cmd($fp, 'STARTTLS', [220], 'STARTTLS');
            if (!$r['ok']) {
                return ['ok' => false, 'error' => 'SMTP ' . $r['step'] . ': ' . $r['reply']];
            }
            if (!stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                return ['ok' => false, 'error' => 'SMTP STARTTLS handshake failed'];
            }
            $r = monitor_smtp_cmd($fp, 'EHLO ' . $ehloHost, [250], 'EHLO');
            if (!$r['ok']) {
                return ['ok' => false, 'error' => 'SMTP ' . $r['step'] . ': ' . $r['reply']];
            }
        }
        if ($username !== '') {
            $r = monitor_smtp_cmd($fp, 'AUTH LOGIN', [334], 'AUTH LOGIN');
            if (!$r['ok']) {
                return ['ok' => false, 'error' => 'SMTP ' . $r['step'] . ': ' . $r['reply']];
            }
            $r = monitor_smtp_cmd($fp, base64_encode($username), [334], 'AUTH USER');
            if (!$r['ok']) {
                return ['ok' => false, 'error' => 'SMTP ' . $r['step'] . ': ' . $r['reply']];
            }
            $r = monitor_smtp_cmd($fp, base64_encode($password), [235], 'AUTH PASS');
            if (!$r['ok']) {
                return ['ok' => false, 'error' => 'SMTP ' . $r['step'] . ': ' . $r['reply']];
            }
        }
        $r = monitor_smtp_cmd($fp, 'MAIL FROM:<' . $fromAddr . '>', [250], 'MAIL FROM');
        if (!$r['ok']) {
            return ['ok' => false, 'error' => 'SMTP ' . $r['step'] . ': ' . $r['reply']];
        }
        $r = monitor_smtp_cmd($fp, 'RCPT TO:<' . $to . '>', [250, 251], 'RCPT TO');
        if (!$r['ok']) {
            return ['ok' => false, 'error' => 'SMTP ' . $r['step'] . ': ' . $r['reply']];
        }
        $r = monitor_smtp_cmd($fp, 'DATA', [354], 'DATA');
        if (!$r['ok']) {
            return ['ok' => false, 'error' => 'SMTP ' . $r['step'] . ': ' . $r['reply']];
        }
        $encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
        $data = 'From: ' . $fromHeader . "\r\n"
            . 'To: ' . $to . "\r\n"
            . 'Subject: ' . $encodedSubject . "\r\n"
            . 'MIME-Version: 1.0' . "\r\n"
            . 'Content-Type: text/plain; charset=UTF-8' . "\r\n"
            . 'Content-Transfer-Encoding: 8bit' . "\r\n"
            . 'X-Mailer: BattleCity-Monitor/' . MONITOR_VERSION . "\r\n"
            . 'Date: ' . gmdate('r') . "\r\n"
            . "\r\n" . str_replace("\r\n", "\n", $body) . "\r\n";
        $stuffed = preg_replace('/^\./m', '..', str_replace("\n", "\r\n", $data));
        fwrite($fp, $stuffed . "\r\n.\r\n");
        $r = monitor_smtp_expect($fp, [250], 'DATA END');
        if (!$r['ok']) {
            return ['ok' => false, 'error' => 'SMTP ' . $r['step'] . ': ' . $r['reply']];
        }
        @fwrite($fp, "QUIT\r\n");
        return ['ok' => true, 'error' => null];
    } finally {
        @fclose($fp);
    }
}

function monitor_relay_send(string $to, string $fromHeader, string $subject, string $body, array $relayCfg): array
{
    $type = strtolower(trim((string)($relayCfg['type'] ?? 'formsubmit')));
    $url = trim((string)($relayCfg['url'] ?? ''));
    if ($url === '' && $type === 'formsubmit') {
        $url = 'https://formsubmit.co/ajax/' . rawurlencode($to);
    }
    if ($url === '' && $type === 'resend') {
        $url = 'https://api.resend.com/emails';
    }
    if ($url === '') {
        return ['ok' => false, 'error' => 'monitoring.email.relay.url is not configured'];
    }
    $fromAddr = monitor_email_address($fromHeader);
    if ($type === 'formsubmit') {
        $payload = [
            'name' => 'BattleCity Monitor',
            'email' => $fromAddr !== '' ? $fromAddr : 'noreply@co542363.tw1.ru',
            'message' => $body,
            '_subject' => $subject,
            '_template' => 'box',
            '_captcha' => 'false',
        ];
    } elseif ($type === 'resend') {
        // Resend accepts onboarding@resend.dev as sender for the account owner's address.
        $payload = [
            'from' => $fromHeader,
            'to' => [$to],
            'subject' => $subject,
            'text' => $body,
        ];
    } else {
        $payload = ['to' => $to, 'from' => $fromHeader, 'subject' => $subject, 'text' => $body];
    }
    $ch = curl_init($url);
    if ($ch === false) {
        return ['ok' => false, 'error' => 'cannot initialize cURL for email relay'];
    }
    $headers = ['Content-Type: application/json', 'Accept: application/json', 'User-Agent: BattleCity-Monitor/' . MONITOR_VERSION];
    $token = trim((string)($relayCfg['token'] ?? ''));
    if ($token !== '') {
        $headers[] = 'Authorization: Bearer ' . $token;
    }
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => 20,
    ]);
    $raw = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if ($raw === false || $status < 200 || $status >= 300) {
        return ['ok' => false, 'error' => "email relay failed: HTTP $status $err " . substr((string)$raw, 0, 200)];
    }
    $json = json_decode((string)$raw, true);
    $success = true;
    if (is_array($json)) {
        if (isset($json['success'])) {
            $success = filter_var($json['success'], FILTER_VALIDATE_BOOLEAN);
        } elseif (isset($json['ok'])) {
            $success = (bool)$json['ok'];
        }
    }
    return ['ok' => $success, 'error' => $success ? null : substr((string)$raw, 0, 300)];
}

function monitor_send_email(string $subject, string $body, string $kind = 'report'): array
{
    $cfg = monitor_config();
    $to = trim((string)($cfg['email']['to'] ?? ''));
    $from = trim((string)($cfg['email']['from'] ?? ''));
    if ($from === '') {
        $from = 'BattleCity Monitor <noreply@co542363.tw1.ru>';
    }
    if ($to === '' || !filter_var($to, FILTER_VALIDATE_EMAIL)) {
        return ['ok' => false, 'to' => $to, 'subject' => $subject, 'error' => 'monitoring.email.to is not configured', 'notification_id' => null];
    }
    $provider = strtolower(trim((string)($cfg['email']['provider'] ?? 'auto')));
    $smtp = is_array($cfg['email']['smtp'] ?? null) ? $cfg['email']['smtp'] : [];
    $relay = is_array($cfg['email']['relay'] ?? null) ? $cfg['email']['relay'] : [];
    if ($provider === 'auto') {
        if (trim((string)($smtp['host'] ?? '')) !== '') {
            $provider = 'smtp';
        } elseif (trim((string)($relay['url'] ?? '')) !== ''
            || (($relay['type'] ?? '') === 'resend' && trim((string)($relay['token'] ?? '')) !== '')) {
            $provider = 'relay';
        } else {
            $provider = 'mail';
        }
    }
    $result = ['ok' => false, 'error' => null];
    $usedProvider = $provider;
    if ($provider === 'smtp') {
        $result = monitor_smtp_send($to, $from, $subject, $body, $smtp);
    } elseif ($provider === 'relay' || $provider === 'formsubmit') {
        $result = monitor_relay_send($to, $from, $subject, $body, $relay);
        $usedProvider = 'relay';
    } else {
        $encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
        $headers = implode("\r\n", [
            'MIME-Version: 1.0',
            'Content-Type: text/plain; charset=UTF-8',
            'Content-Transfer-Encoding: 8bit',
            'From: ' . $from,
            'X-Mailer: BattleCity-Monitor/' . MONITOR_VERSION,
        ]);
        $ok = false;
        $lastError = null;
        set_error_handler(static function (int $severity, string $message) use (&$lastError): bool {
            $lastError = $message;
            return true;
        });
        try {
            $ok = mail($to, $encodedSubject, $body, $headers);
        } catch (Throwable $e) {
            $lastError = $e->getMessage();
        } finally {
            restore_error_handler();
        }
        $result = ['ok' => (bool)$ok, 'error' => $ok ? null : ($lastError ?: 'mail() returned false')];
    }
    $ok = !empty($result['ok']);
    $error = $ok ? null : (string)($result['error'] ?? 'email send failed');
    if (!$ok) {
        error_log('battlecity monitor email failed: ' . $error);
    }
    $notificationId = monitor_log_notification($kind, $subject, $to, $body, $ok, $error);
    return [
        'ok' => $ok,
        'provider' => $usedProvider,
        'to' => $to,
        'subject' => $subject,
        'error' => $error,
        'notification_id' => $notificationId,
    ];
}

function monitor_alert_last_sent(string $alertKey): ?int
{
    try {
        $stmt = db()->prepare('SELECT UNIX_TIMESTAMP(last_sent_at) AS ts FROM bc_monitor_alerts WHERE alert_key = ?');
        $stmt->execute([$alertKey]);
        $ts = $stmt->fetchColumn();
        return $ts !== false && $ts !== null ? (int)$ts : null;
    } catch (Throwable $e) {
        return null;
    }
}

function monitor_alert_mark_sent(string $alertKey, array $meta = []): void
{
    try {
        $stmt = db()->prepare(
            'INSERT INTO bc_monitor_alerts (alert_key, last_sent_at, meta) VALUES (?, NOW(), ?)
             ON DUPLICATE KEY UPDATE last_sent_at = NOW(), meta = VALUES(meta)'
        );
        $stmt->execute([$alertKey, monitor_trunc(json_encode($meta, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), 500)]);
    } catch (Throwable $e) {
        error_log('battlecity monitor alert_mark_sent: ' . $e->getMessage());
    }
}

function monitor_check_alerts(bool $dryRun = false, bool $force = false): array
{
    $cfg = monitor_config();
    $alertsCfg = $cfg['alerts'];
    $out = [
        'checked_at' => gmdate('c'),
        'dry_run' => $dryRun,
        'alerts' => [],
    ];
    if (empty($alertsCfg['enabled']) && !$force) {
        return $out;
    }
    $pdo = db();
    $now = time();
    $windowMinutes = max(1, (int)($alertsCfg['error_window_minutes'] ?? 60));
    $windowFrom = $now - $windowMinutes * 60;
    $minRequests = max(1, (int)($alertsCfg['error_min_requests'] ?? 2));
    $threshold = min(1.0, max(0.0, (float)($alertsCfg['error_rate_threshold'] ?? 0.5)));
    $errorCooldown = max(1, (int)($alertsCfg['error_cooldown_minutes'] ?? 60));
    $budgetCooldown = max(1, (int)($alertsCfg['budget_cooldown_minutes'] ?? 1440));
    $budgetUsd = (float)$cfg['budget_usd'];

    $triggered = [];

    // Error spike over the configured rolling window.
    $winStmt = $pdo->prepare(
        "SELECT COUNT(*) AS requests, COALESCE(SUM(status = 'error'), 0) AS errors,
                COALESCE(SUM(is_retry = 1), 0) AS retries
         FROM bc_model_requests WHERE created_at >= FROM_UNIXTIME(?) AND created_at <= FROM_UNIXTIME(?)"
    );
    $winStmt->execute([$windowFrom, $now]);
    $win = $winStmt->fetch() ?: [];
    $winRequests = (int)($win['requests'] ?? 0);
    $winErrors = (int)($win['errors'] ?? 0);
    $winRate = $winRequests > 0 ? $winErrors / $winRequests : 0.0;
    if ($winRequests >= $minRequests && $winErrors > 0 && $winRate > $threshold) {
        $key = 'error-spike';
        $last = monitor_alert_last_sent($key);
        $due = $force || $last === null || ($last + $errorCooldown * 60) <= $now;
        $triggered[] = [
            'key' => $key,
            'type' => 'error_spike',
            'triggered' => true,
            'reason' => sprintf(
                '%d errors out of %d requests (%.1f%%) in the last %d minutes (threshold %.1f%%, min %d requests)',
                $winErrors,
                $winRequests,
                $winRate * 100,
                $windowMinutes,
                $threshold * 100,
                $minRequests
            ),
            'due' => $due,
            'cooldown_minutes' => $errorCooldown,
            'window_requests' => $winRequests,
            'window_errors' => $winErrors,
            'window_error_rate' => round($winRate, 4),
            'window_retries' => (int)($win['retries'] ?? 0),
            'subject' => sprintf('BattleCity: всплеск ошибок AI-запросов — %.1f%% за %d мин', $winRate * 100, $windowMinutes),
            'period' => ['from' => (string)$windowFrom, 'to' => (string)$now],
        ];
    } else {
        $triggered[] = [
            'key' => 'error-spike',
            'type' => 'error_spike',
            'triggered' => false,
            'reason' => sprintf(
                '%d errors out of %d requests (%.1f%%) in the last %d minutes',
                $winErrors,
                $winRequests,
                $winRate * 100,
                $windowMinutes
            ),
        ];
    }

    // Budget overrun for the current UTC calendar month.
    $monthFrom = gmmktime(0, 0, 0, (int)gmdate('n', $now), 1, (int)gmdate('Y', $now));
    $monthStmt = $pdo->prepare(
        "SELECT COUNT(*) AS requests, COALESCE(SUM(cost_usd), 0) AS cost_usd
         FROM bc_model_requests WHERE created_at >= FROM_UNIXTIME(?) AND created_at <= FROM_UNIXTIME(?)"
    );
    $monthStmt->execute([$monthFrom, $now]);
    $month = $monthStmt->fetch() ?: [];
    $monthCost = round((float)($month['cost_usd'] ?? 0), 6);
    if ($budgetUsd > 0 && $monthCost > $budgetUsd) {
        $key = 'budget:' . gmdate('Y-m', $now);
        $last = monitor_alert_last_sent($key);
        $due = $force || $last === null || ($last + $budgetCooldown * 60) <= $now;
        $triggered[] = [
            'key' => $key,
            'type' => 'budget',
            'triggered' => true,
            'reason' => sprintf(
                'Monthly AI spend $%.6f exceeds the $%.2f budget (period %s)',
                $monthCost,
                $budgetUsd,
                gmdate('Y-m', $now)
            ),
            'due' => $due,
            'cooldown_minutes' => $budgetCooldown,
            'month_spent_usd' => $monthCost,
            'budget_usd' => $budgetUsd,
            'month_requests' => (int)($month['requests'] ?? 0),
            'subject' => sprintf('BattleCity: превышен бюджет AI-запросов ($%.2f из $%.2f)', $monthCost, $budgetUsd),
            'period' => ['from' => (string)$monthFrom, 'to' => (string)$now],
        ];
    } else {
        $triggered[] = [
            'key' => 'budget:' . gmdate('Y-m', $now),
            'type' => 'budget',
            'triggered' => false,
            'reason' => sprintf('Monthly AI spend $%.6f is within the $%.2f budget', $monthCost, $budgetUsd),
        ];
    }

    foreach ($triggered as &$alert) {
        if (empty($alert['triggered'])) {
            $out['alerts'][] = $alert;
            continue;
        }
        if (empty($alert['due'])) {
            $alert['sent'] = false;
            $alert['skipped'] = 'cooldown';
            $out['alerts'][] = $alert;
            continue;
        }
        $summary = monitor_summary(null, (string)$alert['period']['from'], (string)$alert['period']['to']);
        if ($alert['type'] === 'error_spike') {
            $head = "ВНИМАНИЕ: всплеск ошибок запросов к модели.\n"
                . $alert['reason'] . "\n\n";
        } else {
            $head = "ВНИМАНИЕ: превышен месячный бюджет на AI-запросы.\n"
                . $alert['reason'] . "\n\n";
        }
        $body = $head . monitor_report_text($summary);
        if ($dryRun) {
            $alert['sent'] = false;
            $alert['dry_run'] = true;
            $out['alerts'][] = $alert;
            continue;
        }
        $send = monitor_send_email((string)$alert['subject'], $body, 'alert');
        $alert['sent'] = (bool)$send['ok'];
        $alert['email'] = $send;
        if ($send['ok'] || $send['notification_id'] !== null) {
            monitor_alert_mark_sent((string)$alert['key'], [
                'type' => $alert['type'],
                'reason' => $alert['reason'],
                'notification_id' => $send['notification_id'],
            ]);
        }
        $out['alerts'][] = $alert;
    }
    unset($alert);
    return $out;
}

function monitor_report(string $period = 'week', ?string $from = null, ?string $to = null, bool $dryRun = false): array
{
    $summary = monitor_summary($period, $from, $to);
    $text = monitor_report_text($summary);
    $periodName = (string)($summary['period']['name'] ?? $period);
    $subject = $periodName === 'week'
        ? 'BattleCity: еженедельный отчёт мониторинга AI-запросов'
        : 'BattleCity: отчёт мониторинга AI-запросов (' . $periodName . ')';
    if ($dryRun) {
        return [
            'ok' => true,
            'sent' => false,
            'dry_run' => true,
            'subject' => $subject,
            'text' => $text,
            'summary' => $summary,
        ];
    }
    $send = monitor_send_email($subject, $text, 'report');
    return [
        'ok' => (bool)$send['ok'],
        'sent' => (bool)$send['ok'],
        'dry_run' => false,
        'subject' => $subject,
        'email' => $send,
        'text' => $text,
        'summary' => $summary,
    ];
}

function monitor_notifications(int $limit = 20): array
{
    $limit = max(1, min(100, $limit));
    $stmt = db()->prepare(
        'SELECT id, UNIX_TIMESTAMP(created_at) AS created_ts, kind, subject, recipient, ok, error_message,
                SUBSTRING(body, 1, 2000) AS body_preview
         FROM bc_monitor_notifications ORDER BY id DESC LIMIT ?'
    );
    $stmt->bindValue(1, $limit, PDO::PARAM_INT);
    $stmt->execute();
    $rows = [];
    foreach ($stmt->fetchAll() as $row) {
        $rows[] = [
            'id' => (int)$row['id'],
            'created_at' => gmdate('c', (int)$row['created_ts']),
            'kind' => (string)$row['kind'],
            'subject' => (string)$row['subject'],
            'recipient' => (string)$row['recipient'],
            'ok' => (bool)$row['ok'],
            'error_message' => $row['error_message'] !== null ? (string)$row['error_message'] : null,
            'body_preview' => (string)($row['body_preview'] ?? ''),
        ];
    }
    return $rows;
}
