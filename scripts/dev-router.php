<?php
// Router for the PHP built-in server used by scripts/deploy-local.ps1.
// /api/... goes to the API front controller; everything else is served from web/.
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
if ($path === '/api/mcp.php') {
    require dirname(__DIR__) . '/api/mcp.php';
    return true;
}
if (strpos($path, '/api/') === 0 || $path === '/api') {
    require dirname(__DIR__) . '/api/index.php';
    return true;
}
return false;
