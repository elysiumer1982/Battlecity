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
    // Survival map generator: any OpenAI-compatible chat-completions endpoint.
    // Empty key/url disables the AI call and the server uses its procedural fallback map.
    'map_ai' => [
        'url' => 'https://opencode.ai/inference/go/openai/v1/chat/completions',
        'key' => '',
        'model' => 'glm-5.3-flash',
        'timeout' => 60,
        'attempts' => 2,
    ],
    // Bearer token for the survival-map MCP endpoint (api/mcp.php). Empty disables MCP.
    'mcp' => [
        'token' => '',
    ],
];
