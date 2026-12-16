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
    // Survival map generator: ordered list of OpenAI-compatible providers (failover in order;
    // entries with an empty key are skipped). Leave every key empty to use the procedural fallback.
    'map_ai' => [
        'providers' => [
            [
                'name' => 'gemini',
                'url' => 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
                'key' => '',
                'model' => 'gemini-3.5-flash-lite',
                'timeout' => 40,
                'attempts' => 2,
                'max_tokens' => 1500,
                'temperature' => 0.9,
            ],
            [
                'name' => 'openrouter-glm',
                'url' => 'https://openrouter.ai/api/v1/chat/completions',
                'key' => '',
                'model' => 'z-ai/glm-5.3:free',
                'timeout' => 60,
                'attempts' => 2,
                'max_tokens' => 2500,
                'temperature' => 0.9,
                'headers' => ['X-Title' => 'BattleCity'],
            ],
            [
                'name' => 'groq',
                'url' => 'https://api.groq.com/openai/v1/chat/completions',
                'key' => '',
                'model' => 'llama-3.3-70b-versatile',
                'timeout' => 30,
                'attempts' => 2,
                'max_tokens' => 1500,
                'temperature' => 0.9,
            ],
            [
                'name' => 'cerebras',
                'url' => 'https://api.cerebras.ai/v1/chat/completions',
                'key' => '',
                'model' => 'gpt-oss-120b',
                'timeout' => 40,
                'attempts' => 2,
                'max_tokens' => 2500,
                'temperature' => 0.9,
            ],
            [
                'name' => 'mistral',
                'url' => 'https://api.mistral.ai/v1/chat/completions',
                'key' => '',
                'model' => 'mistral-small-latest',
                'timeout' => 40,
                'attempts' => 2,
                'max_tokens' => 1500,
                'temperature' => 0.9,
            ],
            [
                'name' => 'sambanova',
                'url' => 'https://api.sambanova.ai/v1/chat/completions',
                'key' => '',
                'model' => 'GLM-5.3',
                'timeout' => 50,
                'attempts' => 2,
                'max_tokens' => 1400,
                'temperature' => 0.9,
                'disable_thinking' => true,
            ],
        ],
    ],
    // Bearer token for the survival-map MCP endpoint (api/mcp.php). Empty disables MCP.
    'mcp' => [
        'token' => '',
    ],
    // Bearer token for the Prometheus metrics endpoint (GET /api/metrics), used by Grafana Cloud
    // Metrics Endpoint. Empty disables the endpoint.
    'metrics' => [
        'token' => '',
    ],
];
