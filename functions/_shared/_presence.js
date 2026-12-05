export const DISCONNECT_GRACE_MS = 700;
export const HEARTBEAT_TIMEOUT_MS = 10_000;
export const VISITOR_ONLINE_WINDOW_MS = 15_000;
// A meeting with no activity at all (messages, presence or joins) for this
// long is ended for everyone and its data is erased.
export const MEETING_IDLE_TIMEOUT_MS = 3_600_000;
const IDLE_SWEEP_INTERVAL_MS = 300_000;
let lastIdleSweepAt = 0;

// Deletes a room and everything attached to it, leaving no trace behind.
export async function eraseRoom(db, roomId) {
  await db.batch(
    [
      { sql: "DELETE FROM message_reactions WHERE room_id = ?", args: [roomId] },
      { sql: "DELETE FROM message_media WHERE room_id = ?", args: [roomId] },
      { sql: "DELETE FROM messages WHERE room_id = ?", args: [roomId] },
      { sql: "DELETE FROM video_signals WHERE room_id = ?", args: [roomId] },
      { sql: "DELETE FROM room_events WHERE room_id = ?", args: [roomId] },
      { sql: "DELETE FROM room_join_requests WHERE room_id = ?", args: [roomId] },
      { sql: "DELETE FROM room_members WHERE room_id = ?", args: [roomId] },
      { sql: "DELETE FROM rooms WHERE id = ?", args: [roomId] },
    ],
    "write"
  );
}

// Ends meetings that have been completely silent for an hour. The sweep is
// throttled per isolate so heartbeats do not run it on every request.
export async function expireIdleMeetings(db, now = Date.now(), { force = false } = {}) {
  if (!force && now - lastIdleSweepAt < IDLE_SWEEP_INTERVAL_MS) {
    return { idleMeetingsEnded: 0, skipped: true };
  }
  lastIdleSweepAt = now;

  const idle = await db.execute({
    sql: `SELECT r.id FROM rooms r
          WHERE r.status = 'active'
            AND MAX(
              COALESCE((SELECT MAX(m.created_at) FROM messages m WHERE m.room_id = r.id), 0),
              COALESCE((SELECT MAX(rm.last_seen) FROM room_members rm WHERE rm.room_id = r.id), 0),
              COALESCE(r.created_at, 0)
            ) <= ?`,
    args: [now - MEETING_IDLE_TIMEOUT_MS],
  });

  for (const row of idle.rows) {
    await eraseRoom(db, row.id);
  }

  return { idleMeetingsEnded: idle.rows.length, skipped: false };
}

export async function hasDatabaseTable(db, tableName) {
  const result = await db.execute({
    sql: "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1",
    args: [tableName],
  });
  return result.rows.length > 0;
}

// Removes members that have not sent a heartbeat or message within the
// inactivity window. The room-level side effects are kept in one batch so a
// disconnect can never leave a half-closed room behind.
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

  if (pending.rows.length === 0) return 0;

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
        sql: `DELETE FROM room_events
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      },
      {
        sql: `DELETE FROM room_join_requests
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      },
      {
        sql: `DELETE FROM room_members
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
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
        sql: `DELETE FROM message_media
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      },
      {
        sql: `DELETE FROM message_reactions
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

  // A member row is only useful while it represents a live participant. Left
  // rows are removed from the database as soon as the room has been finalized.
  statements.push({
    sql: "DELETE FROM room_members WHERE room_id = ? AND left_at IS NOT NULL",
    args: [roomId],
  });
  // Stale pending requests disappear from the host panel after the same
  // inactivity window. They are cancelled rather than deleted so a returning
  // visitor sees a clear "request cancelled" state instead of a missing room.
  statements.push({
    sql: `UPDATE room_join_requests
          SET status = 'cancelled', decided_at = ?
          WHERE room_id = ? AND status = 'pending'
            AND COALESCE(last_seen, created_at) <= ?`,
    args: [now, roomId, now - HEARTBEAT_TIMEOUT_MS],
  });

  await db.batch(statements, "write");
  return pending.rows.length;
}

// Global sweep used by the admin dashboard and cleanup control. It finds every
// room with inactive members, then prunes stale waiting users and requests.
export async function cleanupInactiveData(db, now = Date.now()) {
  const staleRooms = await db.execute({
    sql: `SELECT room_id, COUNT(*) AS member_count FROM room_members
          WHERE left_at IS NULL
            AND (
              disconnect_requested_at <= ?
              OR last_seen <= ?
            )
          GROUP BY room_id`,
    args: [now - DISCONNECT_GRACE_MS, now - HEARTBEAT_TIMEOUT_MS],
  });

  let membersRemoved = 0;
  for (const row of staleRooms.rows) {
    membersRemoved += Number(row.member_count) || 0;
    await finalizeInactiveMembers(db, row.room_id, now);
  }

  const idleMeetings = await expireIdleMeetings(db, now, { force: true });

  const waiting = await db.execute({
    sql: "DELETE FROM waiting_users WHERE created_at <= ?",
    args: [now - HEARTBEAT_TIMEOUT_MS],
  });
  const expiredRequests = await db.execute({
    sql: `UPDATE room_join_requests
          SET status = 'cancelled', decided_at = ?
          WHERE status = 'pending'
            AND COALESCE(last_seen, created_at) <= ?`,
    args: [now, now - HEARTBEAT_TIMEOUT_MS],
  });
  const oldRequests = await db.execute({
    sql: `DELETE FROM room_join_requests
          WHERE status != 'pending'
            AND COALESCE(decided_at, created_at) <= ?`,
    args: [now - 3_600_000],
  });
  const leftRecords = await db.execute({
    sql: "DELETE FROM room_members WHERE left_at IS NOT NULL AND left_at <= ?",
    args: [now - HEARTBEAT_TIMEOUT_MS],
  });
  const stalePresence = await db.execute({
    sql: "DELETE FROM site_presence WHERE last_seen <= ?",
    args: [now - 45_000],
  });
  let staleVisitorTabsRemoved = 0;
  if (await hasDatabaseTable(db, "site_presence_tabs")) {
    const staleVisitorTabs = await db.execute({
      sql: "DELETE FROM site_presence_tabs WHERE last_seen <= ?",
      args: [now - VISITOR_ONLINE_WINDOW_MS],
    });
    staleVisitorTabsRemoved = staleVisitorTabs.rowsAffected || 0;
  }
  const orphanMedia = await db.execute({
    sql: `DELETE FROM message_media
          WHERE room_id NOT IN (SELECT id FROM rooms)`,
  });

  return {
    roomsCleaned: staleRooms.rows.length,
    idleMeetingsEnded: idleMeetings.idleMeetingsEnded,
    membersRemoved,
    waitingRemoved: waiting.rowsAffected || 0,
    requestsCancelled: expiredRequests.rowsAffected || 0,
    oldRequestsRemoved: oldRequests.rowsAffected || 0,
    leftRecordsRemoved: leftRecords.rowsAffected || 0,
    stalePresenceRemoved: stalePresence.rowsAffected || 0,
    staleVisitorTabsRemoved,
    orphanMediaRemoved: orphanMedia.rowsAffected || 0,
  };
}
