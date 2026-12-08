-- Run only if upgrading an existing v1 D1 database to v2:
-- npx wrangler d1 execute yt-stamp-db --remote --file=./migration-002.sql

ALTER TABLE videos ADD COLUMN folder TEXT NOT NULL DEFAULT '';
ALTER TABLE stamps ADD COLUMN notes TEXT NOT NULL DEFAULT '';
ALTER TABLE stamps ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';

CREATE INDEX IF NOT EXISTS idx_videos_folder ON videos(folder);
CREATE INDEX IF NOT EXISTS idx_stamps_color  ON stamps(color);
