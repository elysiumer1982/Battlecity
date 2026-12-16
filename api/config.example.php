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
    // Per-model-request monitoring API (GET/POST /api/monitoring), agent access and email
    // reports/alerts. 'pricing' is USD per 1M tokens (estimated cost; free/local models can be 0).
    'monitoring' => [
        'token' => '',
        'budget_usd' => 60.0,
        'currency' => 'USD',
        'timezone' => 'UTC',
        'default_pricing' => ['prompt_per_million' => 0.0, 'completion_per_million' => 0.0],
        'pricing' => [
            'gemini-3.5-flash-lite' => ['prompt_per_million' => 0.10, 'completion_per_million' => 0.40],
        ],
        'email' => [
            'to' => '',
            'from' => 'BattleCity Monitor <noreply@co542363.tw1.ru>',
            // auto: smtp (when host is set) -> relay (resend/api key or url) -> PHP mail().
            // Shared-host PHP mail() is often blocked; use provider=relay with a Resend key or
            // provider=smtp (for example Gmail app password on smtp.gmail.com:587, tls).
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
                // type=resend posts to https://api.resend.com/emails with Authorization: Bearer
                // <token> (from must be onboarding@resend.dev for the account owner's email or a
                // verified domain sender); type=json posts {to,from,subject,text} to url;
                // type=formsubmit posts to https://formsubmit.co/ajax/<to>.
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
    ],
];
