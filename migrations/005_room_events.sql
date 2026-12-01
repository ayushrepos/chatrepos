CREATE TABLE room_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'member_left',
      'member_removed',
      'room_locked',
      'room_unlocked',
      'room_closed'
    )
  ),
  actor_type TEXT NOT NULL CHECK (actor_type IN ('member', 'admin', 'system')),
  actor_session_id TEXT,
  subject_session_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_room_events_room_id_id
  ON room_events (room_id, id);
