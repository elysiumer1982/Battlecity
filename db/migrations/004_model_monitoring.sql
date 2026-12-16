CREATE TABLE IF NOT EXISTS bc_model_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  request_group CHAR(32) NOT NULL,
  transport VARCHAR(16) NOT NULL DEFAULT 'api',
  provider VARCHAR(64) NULL,
  model VARCHAR(100) NULL,
  attempt_no INT UNSIGNED NOT NULL DEFAULT 1,
  provider_attempt INT UNSIGNED NOT NULL DEFAULT 1,
  is_retry TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('ok','error') NOT NULL,
  error_type VARCHAR(64) NULL,
  error_message VARCHAR(500) NULL,
  http_status SMALLINT UNSIGNED NULL,
  duration_ms INT UNSIGNED NOT NULL DEFAULT 0,
  prompt_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  completion_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  total_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  reasoning_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  cost_usd DECIMAL(12,6) NOT NULL DEFAULT 0,
  finish_reason VARCHAR(32) NULL,
  KEY idx_bc_model_requests_created (created_at),
  KEY idx_bc_model_requests_group (request_group),
  KEY idx_bc_model_requests_status (status, created_at),
  KEY idx_bc_model_requests_provider (provider, model)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bc_tool_calls (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  tool VARCHAR(64) NOT NULL,
  transport VARCHAR(16) NOT NULL DEFAULT 'mcp',
  ok TINYINT(1) NOT NULL DEFAULT 1,
  duration_ms INT UNSIGNED NOT NULL DEFAULT 0,
  error_message VARCHAR(500) NULL,
  KEY idx_bc_tool_calls_created (created_at),
  KEY idx_bc_tool_calls_tool (tool)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bc_monitor_alerts (
  alert_key VARCHAR(80) NOT NULL PRIMARY KEY,
  last_sent_at DATETIME NOT NULL,
  meta VARCHAR(500) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bc_monitor_notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  kind VARCHAR(16) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  recipient VARCHAR(255) NOT NULL,
  body MEDIUMTEXT NOT NULL,
  ok TINYINT(1) NOT NULL DEFAULT 0,
  error_message VARCHAR(500) NULL,
  KEY idx_bc_monitor_notifications_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
