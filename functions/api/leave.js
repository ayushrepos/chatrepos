import { getDb } from "../_shared/_db.js";
import { readSession } from "../_shared/_session.js";
import {
  json,
  methodNotAllowed,
  rateLimit,
  rejectCrossOrigin,
  requireBodySize,
  requireJson,
  tooManyRequests,
} from "../_shared/_security.js";

export async function onRequest({ request: req, env }) {
  if (req.method !== "POST") return methodNotAllowed("POST");

  const originError = rejectCrossOrigin(req);
  if (originError) return originError;
  const contentTypeError = requireJson(req);
  if (contentTypeError) return contentTypeError;
  const bodySizeError = requireBodySize(req);
  if (bodySizeError) return bodySizeError;

  const session = readSession(req, env);
  if (!session) {
    return json({ error: "A secure session is required. Reload the page." }, { status: 401 });
  }
  const sessionId = session.sessionId;

  const limited = rateLimit(req, "leave", 10, 60_000, sessionId);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);
  const limitedByIp = rateLimit(req, "leave-ip", 30, 60_000);
  if (!limitedByIp.ok) return tooManyRequests(limitedByIp.retryAfter);

  let payload;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const roomId = typeof payload.roomId === "string" ? payload.roomId : null;
  if (roomId !== null && (!roomId || roomId.length > 100)) {
    return json({ error: "Invalid roomId." }, { status: 400 });
  }

  const db = getDb(env);
  const statements = [
    {
      sql: "DELETE FROM waiting_users WHERE session_id = ?",
      args: [sessionId],
    },
  ];

  if (roomId) {
    const roomResult = await db.execute({
      sql: "SELECT room_type FROM rooms WHERE id = ? AND status = 'active'",
      args: [roomId],
    });

    if (roomResult.rows[0]?.room_type === "group") {
      const leftAt = Date.now();
      statements.push({
        sql: `UPDATE room_members SET left_at = ?, disconnect_requested_at = NULL
              WHERE room_id = ? AND session_id = ? AND left_at IS NULL`,
        args: [leftAt, roomId, sessionId],
      });
      statements.push({
        sql: `INSERT INTO room_events (
                room_id, event_type, actor_type, actor_session_id,
                subject_session_id, created_at
              )
              SELECT ?, 'member_left', 'member', ?, ?, ?
              WHERE EXISTS (
                SELECT 1 FROM room_members
                WHERE room_id = ? AND session_id = ? AND left_at = ?
              )`,
        args: [roomId, sessionId, sessionId, leftAt, roomId, sessionId, leftAt],
      });
      statements.push({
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
        args: [roomId, roomId, sessionId, roomId, sessionId, leftAt],
      });
      statements.push({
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
      });
      statements.push({
        sql: `INSERT INTO room_events (
                room_id, event_type, actor_type, actor_session_id,
                subject_session_id, created_at
              )
              SELECT ?, 'room_closed', 'member', ?, NULL, ?
              WHERE EXISTS (
                SELECT 1 FROM rooms
                WHERE id = ? AND room_type = 'group'
                  AND status = 'closed' AND closed_by = ?
              )`,
        args: [roomId, sessionId, leftAt, roomId, sessionId],
      });
      statements.push({
        sql: `DELETE FROM room_events
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND room_type = 'group'
                    AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      });
      statements.push({
        sql: `DELETE FROM room_join_requests
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND room_type = 'group'
                    AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      });
      statements.push({
        sql: `DELETE FROM room_members
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND room_type = 'group'
                    AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      });
      statements.push({
        sql: `DELETE FROM messages
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND room_type = 'group'
                    AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      });
      statements.push({
        sql: `DELETE FROM message_media
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND room_type = 'group'
                    AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      });
      statements.push({
        sql: `DELETE FROM message_reactions
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND room_type = 'group'
                    AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      });
      statements.push({
        sql: `DELETE FROM rooms
              WHERE id = ? AND status = 'closed' AND closed_by = ?`,
        args: [roomId, sessionId],
      });
    } else {
      statements.push({
        sql: `UPDATE rooms
              SET status = 'closed', closed_by = ?
              WHERE id = ? AND status = 'active' AND room_type = 'random'
                AND (user_a = ? OR user_b = ?)`,
        args: [sessionId, roomId, sessionId, sessionId],
      });
      statements.push({
        sql: `UPDATE room_members SET left_at = ?, disconnect_requested_at = NULL
              WHERE room_id = ? AND left_at IS NULL
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND status = 'closed' AND closed_by = ?
                )`,
        args: [Date.now(), roomId, roomId, sessionId],
      });
      statements.push({
        sql: `DELETE FROM room_events
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      });
      statements.push({
        sql: `DELETE FROM room_join_requests
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      });
      statements.push({
        sql: `DELETE FROM room_members
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      });
      statements.push({
        sql: `DELETE FROM messages
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      });
      statements.push({
        sql: `DELETE FROM message_media
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      });
      statements.push({
        sql: `DELETE FROM message_reactions
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? 
                    AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      });
      statements.push({
        sql: `DELETE FROM rooms
              WHERE id = ? AND status = 'closed' AND closed_by = ?`,
        args: [roomId, sessionId],
      });
    }
  }

  await db.batch(statements, "write");
  return json({ status: "left" });
}
