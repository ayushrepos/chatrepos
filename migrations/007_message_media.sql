-- Rich messages: plain text, stickers, photos, and voice notes.
--
-- Message media is kept in its own table so polling the message list only
-- returns lightweight metadata. Binary bodies are stored as BLOBs and fetched
-- on demand through /api/media, scoped to the authenticated room participant.
ALTER TABLE messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'text';
ALTER TABLE messages ADD COLUMN media_id TEXT;

CREATE TABLE message_media (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  sender_session_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('image', 'voice')),
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  duration_ms INTEGER,
  data BLOB NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_message_media_room
  ON message_media (room_id, created_at);

CREATE UNIQUE INDEX idx_messages_media_id
  ON messages (media_id)
  WHERE media_id IS NOT NULL;
