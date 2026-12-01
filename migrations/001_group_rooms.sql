ALTER TABLE rooms ADD COLUMN room_type TEXT NOT NULL DEFAULT 'random';
ALTER TABLE rooms ADD COLUMN name TEXT;
ALTER TABLE rooms ADD COLUMN code TEXT;

CREATE UNIQUE INDEX idx_rooms_code
  ON rooms (code)
  WHERE code IS NOT NULL;

CREATE TABLE room_members (
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  left_at INTEGER,
  PRIMARY KEY (room_id, session_id)
);

CREATE INDEX idx_room_members_active
  ON room_members (room_id, left_at, last_seen);

CREATE TRIGGER limit_group_room_members
BEFORE INSERT ON room_members
WHEN (SELECT room_type FROM rooms WHERE id = NEW.room_id) = 'group'
  AND NEW.left_at IS NULL
  AND (
    SELECT COUNT(*) FROM room_members
    WHERE room_id = NEW.room_id AND left_at IS NULL
  ) >= 10
BEGIN
  SELECT RAISE(ABORT, 'group room is full');
END;
