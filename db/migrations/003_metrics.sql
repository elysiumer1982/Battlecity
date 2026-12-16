CREATE TABLE IF NOT EXISTS bc_map_runs (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  source ENUM('ai','fallback') NOT NULL,
  provider VARCHAR(64) NULL,
  model VARCHAR(100) NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  latency_ms INT UNSIGNED NOT NULL DEFAULT 0,
  error_count INT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_bc_map_runs_created (created_at),
  KEY idx_bc_map_runs_source_provider (source, provider)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
