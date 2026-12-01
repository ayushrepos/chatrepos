export const DISCONNECT_GRACE_MS = 700;
const HEARTBEAT_TIMEOUT_MS = 45_000;

export async function finalizeInactiveMembers(db, roomId, now) {
  const pending = await db.execute({
    sql: `SELECT session_id FROM room_members
          WHERE room_id = ? AND left_at IS NULL
            AND (
              disconnect_requested_at <= ?
              OR last_seen <= ?
            )`,
    args: [roomId, now - DISCONNECT_GRACE_MS, now - HEARTBEAT_TIMEOUT_MS],
  });

  if (pending.rows.length === 0) return;

  const statements = [];
  for (const { session_id: sessionId } of pending.rows) {
    const leftAt = now;
    statements.push(
      {
        sql: `UPDATE rooms
              SET status = 'closed', closed_by = ?
              WHERE id = ? AND room_type = 'random' AND status = 'active'
                AND EXISTS (
                  SELECT 1 FROM room_members
                  WHERE room_id = ? AND session_id = ? AND left_at IS NULL
                    AND (
                      disconnect_requested_at <= ?
                      OR last_seen <= ?
                    )
                )`,
        args: [
          sessionId,
          roomId,
          roomId,
          sessionId,
          now - DISCONNECT_GRACE_MS,
          now - HEARTBEAT_TIMEOUT_MS,
        ],
      },
      {
        sql: `UPDATE room_members SET left_at = ?, disconnect_requested_at = NULL
              WHERE room_id = ? AND left_at IS NULL
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND room_type = 'random'
                    AND status = 'closed' AND closed_by = ?
                )`,
        args: [leftAt, roomId, roomId, sessionId],
      },
      {
        sql: `UPDATE room_members SET left_at = ?, disconnect_requested_at = NULL
              WHERE room_id = ? AND session_id = ? AND left_at IS NULL
                AND (
                  disconnect_requested_at <= ?
                  OR last_seen <= ?
                )`,
        args: [
          leftAt,
          roomId,
          sessionId,
          now - DISCONNECT_GRACE_MS,
          now - HEARTBEAT_TIMEOUT_MS,
        ],
      },
      {
        sql: `UPDATE rooms
              SET host_session_id = (
                SELECT session_id FROM room_members
                WHERE room_id = ? AND left_at IS NULL
                ORDER BY joined_at ASC, session_id ASC LIMIT 1
              )
              WHERE id = ? AND room_type = 'group' AND status = 'active'
                AND host_session_id = ?
                AND EXISTS (
                  SELECT 1 FROM room_members
                  WHERE room_id = ? AND session_id = ? AND left_at = ?
                )`,
        args: [roomId, roomId, sessionId, roomId, sessionId, now],
      },
      {
        sql: `UPDATE rooms
              SET status = 'closed', closed_by = ?
              WHERE id = ? AND room_type = 'group' AND status = 'active'
                AND EXISTS (
                  SELECT 1 FROM room_members
                  WHERE room_id = ? AND session_id = ? AND left_at = ?
                )
                AND NOT EXISTS (
                  SELECT 1 FROM room_members
                  WHERE room_id = ? AND left_at IS NULL
                )`,
        args: [sessionId, roomId, roomId, sessionId, leftAt, roomId],
      },
      {
        sql: `INSERT INTO room_events (
                room_id, event_type, actor_type, actor_session_id,
                subject_session_id, created_at
              )
              SELECT ?, 'member_left', 'system', NULL, ?, ?
              WHERE EXISTS (
                SELECT 1 FROM rooms
                WHERE id = ? AND room_type = 'group'
              )
              AND EXISTS (
                SELECT 1 FROM room_members
                WHERE room_id = ? AND session_id = ? AND left_at = ?
              )`,
        args: [roomId, sessionId, leftAt, roomId, roomId, sessionId, leftAt],
      },
      {
        sql: `INSERT INTO room_events (
                room_id, event_type, actor_type, actor_session_id,
                subject_session_id, created_at
              )
              SELECT ?, 'room_closed', 'system', NULL, NULL, ?
              WHERE EXISTS (
                SELECT 1 FROM rooms
                WHERE id = ? AND room_type = 'group'
                  AND status = 'closed' AND closed_by = ?
              )`,
        args: [roomId, leftAt, roomId, sessionId],
      },
      {
        sql: `DELETE FROM messages
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      },
      {
        sql: `DELETE FROM rooms
              WHERE id = ? AND status = 'closed' AND closed_by = ?`,
        args: [roomId, sessionId],
      }
    );
  }

  await db.batch(statements, "write");
}
