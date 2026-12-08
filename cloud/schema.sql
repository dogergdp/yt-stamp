-- YT Stamp v2 — Cloudflare D1 (SQLite) Schema
-- Run locally:  npx wrangler d1 execute yt-stamp-db --local --file=./schema.sql
-- Run remotely: npx wrangler d1 execute yt-stamp-db --remote --file=./schema.sql

CREATE TABLE IF NOT EXISTS videos (
  video_id   TEXT PRIMARY KEY,
  title      TEXT NOT NULL DEFAULT '',
  channel    TEXT NOT NULL DEFAULT '',
  duration   REAL NOT NULL DEFAULT 0,
  folder     TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS stamps (
  id         TEXT PRIMARY KEY,
  video_id   TEXT NOT NULL,
  time       REAL NOT NULL,
  end_time   REAL,
  label      TEXT NOT NULL DEFAULT '',
  notes      TEXT NOT NULL DEFAULT '',
  tags_json  TEXT NOT NULL DEFAULT '[]',
  color      TEXT NOT NULL DEFAULT '#FFD600',
  thumb      TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  FOREIGN KEY (video_id) REFERENCES videos(video_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_videos_updated_at ON videos(updated_at);
CREATE INDEX IF NOT EXISTS idx_videos_folder     ON videos(folder);
CREATE INDEX IF NOT EXISTS idx_stamps_video_id   ON stamps(video_id);
CREATE INDEX IF NOT EXISTS idx_stamps_updated_at ON stamps(updated_at);
CREATE INDEX IF NOT EXISTS idx_stamps_color      ON stamps(color);
