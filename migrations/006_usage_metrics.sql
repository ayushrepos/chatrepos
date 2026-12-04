-- Persistent, real usage metrics for the admin dashboard. Aggregates are stored
-- separately from live rooms so closing a room (which deletes its rows) never
-- destroys the statistics shown to admins.
ALTER TABLE room_join_requests ADD COLUMN last_seen INTEGER;

UPDATE room_join_requests
SET last_seen = created_at
WHERE last_seen IS NULL;

CREATE INDEX idx_room_join_requests_last_seen
  ON room_join_requests (status, last_seen);

CREATE TABLE usage_metrics (
  bucket_kind TEXT NOT NULL CHECK (bucket_kind IN ('hour', 'day')),
  bucket_start INTEGER NOT NULL,
  metric TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_kind, bucket_start, metric)
);

CREATE INDEX idx_usage_metrics_lookup
  ON usage_metrics (bucket_kind, bucket_start, metric);

CREATE TRIGGER usage_messages_insert
AFTER INSERT ON messages
BEGIN
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('hour', (NEW.created_at / 3600000) * 3600000, 'messages_sent', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('day', (NEW.created_at / 86400000) * 86400000, 'messages_sent', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
END;

CREATE TRIGGER usage_rooms_insert
AFTER INSERT ON rooms
BEGIN
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('hour', (NEW.created_at / 3600000) * 3600000, 'rooms_created', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES (
      'hour',
      (NEW.created_at / 3600000) * 3600000,
      CASE WHEN NEW.room_type = 'group' THEN 'group_rooms_created' ELSE 'random_rooms_created' END,
      1
    )
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('day', (NEW.created_at / 86400000) * 86400000, 'rooms_created', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES (
      'day',
      (NEW.created_at / 86400000) * 86400000,
      CASE WHEN NEW.room_type = 'group' THEN 'group_rooms_created' ELSE 'random_rooms_created' END,
      1
    )
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
END;

CREATE TRIGGER usage_members_insert
AFTER INSERT ON room_members
BEGIN
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('hour', (NEW.joined_at / 3600000) * 3600000, 'members_joined', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('day', (NEW.joined_at / 86400000) * 86400000, 'members_joined', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
END;

CREATE TRIGGER usage_members_leave
AFTER UPDATE OF left_at ON room_members
WHEN NEW.left_at IS NOT NULL AND OLD.left_at IS NULL
BEGIN
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('hour', (NEW.left_at / 3600000) * 3600000, 'members_left', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('day', (NEW.left_at / 86400000) * 86400000, 'members_left', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
END;

CREATE TRIGGER usage_join_requests_insert
AFTER INSERT ON room_join_requests
BEGIN
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('hour', (NEW.created_at / 3600000) * 3600000, 'join_requests', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('day', (NEW.created_at / 86400000) * 86400000, 'join_requests', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
END;

CREATE TRIGGER usage_join_requests_status
AFTER UPDATE OF status ON room_join_requests
WHEN NEW.status != OLD.status
BEGIN
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    SELECT
      'hour',
      (COALESCE(NEW.decided_at, NEW.created_at) / 3600000) * 3600000,
      CASE
        WHEN NEW.status = 'pending' THEN 'join_requests'
        ELSE 'join_requests_' || NEW.status
      END,
      1
    WHERE NEW.status IN ('pending', 'approved', 'rejected', 'cancelled')
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    SELECT
      'day',
      (COALESCE(NEW.decided_at, NEW.created_at) / 86400000) * 86400000,
      CASE
        WHEN NEW.status = 'pending' THEN 'join_requests'
        ELSE 'join_requests_' || NEW.status
      END,
      1
    WHERE NEW.status IN ('pending', 'approved', 'rejected', 'cancelled')
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
END;

CREATE TRIGGER usage_rooms_closed
AFTER UPDATE OF status ON rooms
WHEN NEW.status = 'closed' AND OLD.status = 'active'
BEGIN
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('hour', (CAST(strftime('%s', 'now') AS INTEGER) / 3600) * 3600000, 'rooms_closed', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('day', (CAST(strftime('%s', 'now') AS INTEGER) / 86400) * 86400000, 'rooms_closed', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
END;

CREATE TRIGGER usage_rooms_locked
AFTER UPDATE OF locked ON rooms
WHEN NEW.locked = 1 AND OLD.locked = 0
BEGIN
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('hour', (CAST(strftime('%s', 'now') AS INTEGER) / 3600) * 3600000, 'rooms_locked', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('day', (CAST(strftime('%s', 'now') AS INTEGER) / 86400) * 86400000, 'rooms_locked', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
END;

CREATE TRIGGER usage_rooms_unlocked
AFTER UPDATE OF locked ON rooms
WHEN NEW.locked = 0 AND OLD.locked = 1
BEGIN
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('hour', (CAST(strftime('%s', 'now') AS INTEGER) / 3600) * 3600000, 'rooms_unlocked', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('day', (CAST(strftime('%s', 'now') AS INTEGER) / 86400) * 86400000, 'rooms_unlocked', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
END;

CREATE TRIGGER usage_waiting_insert
AFTER INSERT ON waiting_users
BEGIN
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('hour', (NEW.created_at / 3600000) * 3600000, 'waiting_users_joined', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
  INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
    VALUES ('day', (NEW.created_at / 86400000) * 86400000, 'waiting_users_joined', 1)
    ON CONFLICT(bucket_kind, bucket_start, metric)
    DO UPDATE SET value = usage_metrics.value + excluded.value;
END;

-- Backfill the metrics that still exist in live tables when this migration is
-- first applied. Closed rooms have already been deleted by the privacy model,
-- so tracking starts from the data available at migration time.
INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'hour', (created_at / 3600000) * 3600000, 'messages_sent', COUNT(*)
FROM messages
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'day', (created_at / 86400000) * 86400000, 'messages_sent', COUNT(*)
FROM messages
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'hour', (created_at / 3600000) * 3600000, 'rooms_created', COUNT(*)
FROM rooms
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'day', (created_at / 86400000) * 86400000, 'rooms_created', COUNT(*)
FROM rooms
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'hour', (created_at / 3600000) * 3600000, 'group_rooms_created', COUNT(*)
FROM rooms
WHERE room_type = 'group'
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'day', (created_at / 86400000) * 86400000, 'group_rooms_created', COUNT(*)
FROM rooms
WHERE room_type = 'group'
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'hour', (created_at / 3600000) * 3600000, 'random_rooms_created', COUNT(*)
FROM rooms
WHERE room_type = 'random'
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'day', (created_at / 86400000) * 86400000, 'random_rooms_created', COUNT(*)
FROM rooms
WHERE room_type = 'random'
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'hour', (joined_at / 3600000) * 3600000, 'members_joined', COUNT(*)
FROM room_members
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'day', (joined_at / 86400000) * 86400000, 'members_joined', COUNT(*)
FROM room_members
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'hour', (left_at / 3600000) * 3600000, 'members_left', COUNT(*)
FROM room_members
WHERE left_at IS NOT NULL
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'day', (left_at / 86400000) * 86400000, 'members_left', COUNT(*)
FROM room_members
WHERE left_at IS NOT NULL
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'hour', (created_at / 3600000) * 3600000, 'join_requests', COUNT(*)
FROM room_join_requests
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'day', (created_at / 86400000) * 86400000, 'join_requests', COUNT(*)
FROM room_join_requests
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'hour', (created_at / 3600000) * 3600000, 'waiting_users_joined', COUNT(*)
FROM waiting_users
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;

INSERT INTO usage_metrics (bucket_kind, bucket_start, metric, value)
SELECT 'day', (created_at / 86400000) * 86400000, 'waiting_users_joined', COUNT(*)
FROM waiting_users
GROUP BY 2
ON CONFLICT(bucket_kind, bucket_start, metric)
DO UPDATE SET value = usage_metrics.value + excluded.value;
