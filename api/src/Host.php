<?php
declare(strict_types=1);

// Host-level CPU, RAM and disk gauges shared by GET /api/metrics (Grafana Cloud) and
// the /api/monitoring summary/status actions. The live shared host is Linux, so the
// values come from /proc/stat, /proc/loadavg, /proc/meminfo and disk_total_space()/
// disk_free_space() on the document root filesystem. Probes are guarded so a restricted
// host (or local Windows dev machine) still serves the API with null/partial fields.

function host_parse_proc_stat(string $raw): ?array
{
    foreach (preg_split('/\r?\n/', $raw) ?: [] as $line) {
        $line = trim($line);
        if (strpos($line, 'cpu ') !== 0) {
            continue;
        }
        $parts = preg_split('/\s+/', $line) ?: [];
        if (count($parts) < 5 || $parts[0] !== 'cpu') {
            return null;
        }
        $vals = [];
        for ($i = 1; $i < count($parts); $i++) {
            if (!is_numeric($parts[$i])) {
                break;
            }
            $vals[] = (float)$parts[$i];
        }
        if (count($vals) < 4) {
            return null;
        }
        $idle = $vals[3] + ($vals[4] ?? 0.0);
        $total = 0.0;
        // user nice system idle iowait irq softirq steal; guest/guest_nice are already
        // included in user/nice on Linux and must not be added again.
        for ($i = 0; $i < min(8, count($vals)); $i++) {
            $total += $vals[$i];
        }
        if ($total <= 0.0 || $idle < 0.0) {
            return null;
        }
        return ['total' => $total, 'idle' => $idle];
    }
    return null;
}

function host_parse_loadavg(string $raw): ?array
{
    $parts = preg_split('/\s+/', trim($raw)) ?: [];
    if (count($parts) < 3 || !is_numeric($parts[0]) || !is_numeric($parts[1]) || !is_numeric($parts[2])) {
        return null;
    }
    return [
        'load1' => round((float)$parts[0], 2),
        'load5' => round((float)$parts[1], 2),
        'load15' => round((float)$parts[2], 2),
    ];
}

function host_parse_meminfo(string $raw): ?array
{
    $values = [];
    foreach (preg_split('/\r?\n/', $raw) ?: [] as $line) {
        if (preg_match('/^([A-Za-z0-9_()]+):\s+(\d+)(?:\s+kB)?/', $line, $m)) {
            $values[$m[1]] = ((int)$m[2]) * 1024; // /proc/meminfo reports kB
        }
    }
    $total = $values['MemTotal'] ?? 0;
    if ($total <= 0) {
        return null;
    }
    $available = $values['MemAvailable'] ?? null;
    if ($available === null) {
        $available = ($values['MemFree'] ?? 0) + ($values['Buffers'] ?? 0) + ($values['Cached'] ?? 0);
    }
    $available = max(0, min($total, (int)$available));
    $used = max(0, $total - $available);
    return [
        'memory_total_bytes' => (int)$total,
        'memory_used_bytes' => (int)$used,
        'memory_available_bytes' => (int)$available,
        'memory_used_percent' => round($used / $total * 100.0, 2),
    ];
}

function host_cpu_cores(?string $cpuInfoRaw = null): ?int
{
    $raw = $cpuInfoRaw;
    if ($raw === null) {
        $raw = @file_get_contents('/proc/cpuinfo');
    }
    if (is_string($raw) && $raw !== '') {
        $count = preg_match_all('/^processor\s*:/m', $raw);
        if (is_int($count) && $count > 0) {
            return $count;
        }
    }
    $env = getenv('NUMBER_OF_PROCESSORS');
    if (is_string($env) && ctype_digit($env) && (int)$env > 0) {
        return (int)$env;
    }
    return null;
}

function host_cpu_usage_percent(?array $load, ?int $cores): ?float
{
    $statRaw = @file_get_contents('/proc/stat');
    $now = is_string($statRaw) ? host_parse_proc_stat($statRaw) : null;
    if ($now !== null) {
        $stateFile = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'bc_host_cpu_' . md5(__DIR__) . '.json';
        $previous = null;
        $nowTs = microtime(true);
        $fp = @fopen($stateFile, 'c+');
        if ($fp !== false) {
            if (@flock($fp, LOCK_EX)) {
                $existing = stream_get_contents($fp);
                if (is_string($existing) && $existing !== '') {
                    $decoded = json_decode($existing, true);
                    if (is_array($decoded)) {
                        $previous = $decoded;
                    }
                }
                $current = ['total' => $now['total'], 'idle' => $now['idle'], 'ts' => $nowTs];
                @ftruncate($fp, 0);
                @rewind($fp);
                @fwrite($fp, json_encode($current));
                @fflush($fp);
                @flock($fp, LOCK_UN);
            }
            @fclose($fp);
        }
        if (is_array($previous) && isset($previous['total'], $previous['idle'], $previous['ts'])) {
            $deltaTotal = $now['total'] - (float)$previous['total'];
            $deltaIdle = $now['idle'] - (float)$previous['idle'];
            $deltaSec = $nowTs - (float)$previous['ts'];
            // Use the /proc/stat delta for normal Grafana scrape intervals; a stale or
            // first-ever sample falls back to load average per logical core below.
            if ($deltaTotal > 0.0 && $deltaIdle >= 0.0 && $deltaSec >= 0.2 && $deltaSec <= 900.0) {
                $pct = ($deltaTotal - $deltaIdle) / $deltaTotal * 100.0;
                return round(max(0.0, min(100.0, $pct)), 2);
            }
        }
    }
    if (is_array($load) && $cores !== null && $cores > 0 && isset($load['load1'])) {
        return round(max(0.0, min(100.0, ((float)$load['load1'] / $cores) * 100.0)), 2);
    }
    return null;
}

function host_metrics(): array
{
    $cores = host_cpu_cores();
    $loadRaw = @file_get_contents('/proc/loadavg');
    $load = is_string($loadRaw) ? host_parse_loadavg($loadRaw) : null;
    if ($load === null && function_exists('sys_getloadavg')) {
        $sla = @sys_getloadavg();
        if (is_array($sla) && count($sla) >= 3) {
            $load = ['load1' => round((float)$sla[0], 2), 'load5' => round((float)$sla[1], 2), 'load15' => round((float)$sla[2], 2)];
        }
    }
    $cpuUsage = host_cpu_usage_percent($load, $cores);

    $memRaw = @file_get_contents('/proc/meminfo');
    $mem = is_string($memRaw) ? host_parse_meminfo($memRaw) : null;

    $diskPath = dirname(__DIR__, 2);
    $diskTotal = @disk_total_space($diskPath);
    $diskFree = @disk_free_space($diskPath);
    if ((!is_numeric($diskTotal) || !is_numeric($diskFree)) && is_dir(dirname(__DIR__))) {
        $diskTotal = @disk_total_space(dirname(__DIR__));
        $diskFree = @disk_free_space(dirname(__DIR__));
    }
    $diskTotalBytes = is_numeric($diskTotal) && $diskTotal > 0 ? (int)$diskTotal : null;
    $diskFreeBytes = is_numeric($diskFree) && $diskFree >= 0 ? (int)$diskFree : null;
    if ($diskTotalBytes !== null && $diskFreeBytes !== null && $diskFreeBytes > $diskTotalBytes) {
        $diskFreeBytes = $diskTotalBytes;
    }
    $diskUsedBytes = ($diskTotalBytes !== null && $diskFreeBytes !== null) ? max(0, $diskTotalBytes - $diskFreeBytes) : null;
    $diskUsedPercent = ($diskTotalBytes !== null && $diskUsedBytes !== null && $diskTotalBytes > 0)
        ? round($diskUsedBytes / $diskTotalBytes * 100.0, 2)
        : null;

    return [
        'cpu_cores' => $cores,
        'cpu_usage_percent' => $cpuUsage,
        'load1' => $load['load1'] ?? null,
        'load5' => $load['load5'] ?? null,
        'load15' => $load['load15'] ?? null,
        'memory_total_bytes' => $mem['memory_total_bytes'] ?? null,
        'memory_used_bytes' => $mem['memory_used_bytes'] ?? null,
        'memory_available_bytes' => $mem['memory_available_bytes'] ?? null,
        'memory_used_percent' => $mem['memory_used_percent'] ?? null,
        'disk_total_bytes' => $diskTotalBytes,
        'disk_used_bytes' => $diskUsedBytes,
        'disk_free_bytes' => $diskFreeBytes,
        'disk_used_percent' => $diskUsedPercent,
    ];
}
