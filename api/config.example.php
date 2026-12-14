<?php
// Copy to api/config.php and fill in. config.php is git-ignored.
return [
    'db' => [
        'host' => '127.0.0.1',
        'port' => 3306,
        'name' => 'battlecity',
        'user' => 'battlecity',
        'pass' => 'change-me',
    ],
    'token_days' => 30,
    // origins allowed to call the API from another origin (Android WebView, other hosts)
    'cors_origins' => ['http://localhost:8090', 'https://localhost', 'capacitor://localhost'],
];
