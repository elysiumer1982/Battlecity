-- Per-map bonus drop chances (percent per killed enemy) for community maps.
ALTER TABLE bc_custom_maps ADD COLUMN bonus_rates JSON NULL AFTER map_rows;
