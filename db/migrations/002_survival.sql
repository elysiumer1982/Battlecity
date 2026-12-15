ALTER TABLE bc_scores MODIFY COLUMN kills INT UNSIGNED NOT NULL;
ALTER TABLE bc_scores ADD COLUMN mode ENUM('campaign','survival') NOT NULL DEFAULT 'campaign' AFTER result;
