ALTER TABLE rooms ADD COLUMN host_session_id TEXT;

UPDATE rooms
SET host_session_id = COALESCE(
  (
    SELECT session_id FROM room_members
    WHERE room_id = rooms.id AND session_id = rooms.user_a AND left_at IS NULL
    LIMIT 1
  ),
  (
    SELECT session_id FROM room_members
    WHERE room_id = rooms.id AND left_at IS NULL
    ORDER BY joined_at ASC, session_id ASC LIMIT 1
  ),
  NULLIF(user_a, '')
)
WHERE room_type = 'group';

CREATE TABLE room_join_requests (
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  PRIMARY KEY (room_id, session_id)
);

CREATE INDEX idx_room_join_requests_pending
  ON room_join_requests (room_id, status, created_at);

UPDATE rooms SET code = NULL WHERE room_type = 'group';

WITH numbered_rooms AS (
  SELECT id, row_number() OVER (ORDER BY random()) - 1 AS new_code
  FROM rooms
  WHERE room_type = 'group'
)
UPDATE rooms
SET code = (
  SELECT printf('%08d', numbered_rooms.new_code)
  FROM numbered_rooms
  WHERE numbered_rooms.id = rooms.id
)
WHERE room_type = 'group';
