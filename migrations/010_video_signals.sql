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
