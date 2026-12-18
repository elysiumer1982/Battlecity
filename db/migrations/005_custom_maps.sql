-- User-uploaded custom maps for the BattleCity map editor.
CREATE TABLE IF NOT EXISTS bc_custom_maps (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NULL,
  author VARCHAR(20) NOT NULL DEFAULT 'guest',
  title VARCHAR(40) NOT NULL,
  map_rows JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_bc_custom_maps_created (created_at),
  CONSTRAINT fk_bc_custom_maps_user FOREIGN KEY (user_id) REFERENCES bc_users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
