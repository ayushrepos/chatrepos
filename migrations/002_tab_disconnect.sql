ALTER TABLE room_members ADD COLUMN client_id TEXT;
ALTER TABLE room_members ADD COLUMN disconnect_requested_at INTEGER;

CREATE INDEX idx_room_members_disconnect
  ON room_members (room_id, disconnect_requested_at);
