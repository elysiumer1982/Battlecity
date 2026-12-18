-- Per-map bonus spawn places and bonus lifetime (seconds) for community maps.
ALTER TABLE bc_custom_maps ADD COLUMN bonus_spawns JSON NULL AFTER bonus_rates, ADD COLUMN bonus_lifetime SMALLINT UNSIGNED NULL AFTER bonus_spawns;
