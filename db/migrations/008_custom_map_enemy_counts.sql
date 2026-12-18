-- Per-map enemy counts (basic/fast/armor) for community maps.
ALTER TABLE bc_custom_maps ADD COLUMN enemy_counts JSON NULL AFTER bonus_lifetime;
