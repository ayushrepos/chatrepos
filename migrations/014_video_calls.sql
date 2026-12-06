CREATE TABLE IF NOT EXISTS video_signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL,
  from_session TEXT NOT NULL,
  to_session TEXT,
  kind TEXT NOT NULL,
  payload TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_video_signals_room
  ON video_signals (room_id, id);

CREATE INDEX IF NOT EXISTS idx_video_signals_created
  ON video_signals (created_at);

ALTER TABLE rooms ADD COLUMN video_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rooms ADD COLUMN audio_locked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE room_members ADD COLUMN mic_blocked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE room_members ADD COLUMN camera_blocked INTEGER NOT NULL DEFAULT 0;
