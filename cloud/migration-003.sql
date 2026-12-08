-- Run only if upgrading an existing v2 D1 database to add per-timestamp frame thumbnails:
-- npx wrangler d1 execute yt-stamp-db --remote --file=./migration-003.sql

ALTER TABLE stamps ADD COLUMN thumb TEXT NOT NULL DEFAULT '';
