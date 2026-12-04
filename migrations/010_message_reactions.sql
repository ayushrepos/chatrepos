-- Message reactions and per-message actions (unsend, react).
CREATE TABLE IF NOT EXISTS message_reactions (
  message_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, session_id)
);

CREATE INDEX IF NOT EXISTS idx_message_reactions_room
  ON message_reactions (room_id);
