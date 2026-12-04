import { getDb } from "../_shared/_db.js";
import { hasAdminSession } from "../_shared/_admin.js";
import { kickGroupParticipant, setGroupRoomLock } from "../_shared/_room-management.js";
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

  const limited = rateLimit(req, "admin-room", 20, 60_000);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);

  if (!hasAdminSession(req, env)) {
    return json({ error: "Admin authentication required." }, { status: 401 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const roomId = typeof body.roomId === "string" ? body.roomId : "";
  const action = typeof body.action === "string" ? body.action : "";
  const participantSessionId =
    typeof body.participantSessionId === "string" ? body.participantSessionId : "";
  if (!roomId || roomId.length > 100) {
    return json({ error: "A valid roomId is required." }, { status: 400 });
  }

  const now = Date.now();
  const db = getDb(env);

  if (action === "close") {
    await db.batch(
      [
        {
          sql: `INSERT INTO room_events (
                  room_id, event_type, actor_type, actor_session_id,
                  subject_session_id, created_at
                )
                SELECT id, 'room_closed', 'admin', NULL, NULL, ?
                FROM rooms
                WHERE id = ? AND room_type = 'group' AND status = 'active'`,
          args: [now, roomId],
        },
        {
          sql: `UPDATE rooms
                SET status = 'closed', closed_by = 'admin'
                WHERE id = ? AND status = 'active'`,
          args: [roomId],
        },
        {
          sql: `UPDATE room_members SET left_at = ?, disconnect_requested_at = NULL
                WHERE room_id = ? AND left_at IS NULL`,
          args: [now, roomId],
        },
        {
          sql: "DELETE FROM messages WHERE room_id = ?",
          args: [roomId],
        },
        {
          sql: "DELETE FROM message_media WHERE room_id = ?",
          args: [roomId],
        },
        {
          sql: `DELETE FROM rooms
                WHERE id = ? AND status = 'closed' AND closed_by = 'admin'`,
          args: [roomId],
        },
      ],
      "write"
    );
    return json({ status: "closed" });
  }

  if (action === "lock" || action === "unlock") {
    const locked = action === "lock" ? 1 : 0;
    const updated = await setGroupRoomLock(db, roomId, locked, now);
    if (!updated) {
      return json({ error: "Active group room not found." }, { status: 404 });
    }
    return json({ status: locked ? "locked" : "unlocked" });
  }

  if (action === "kick") {
    if (!participantSessionId || participantSessionId.length > 80) {
      return json({ error: "A valid participant is required." }, { status: 400 });
    }

    const roomResult = await db.execute({
      sql: "SELECT room_type, status, user_a, user_b FROM rooms WHERE id = ?",
      args: [roomId],
    });
    const room = roomResult.rows[0];
    if (room?.room_type === "random" && room.status === "active") {
      if (participantSessionId !== room.user_a && participantSessionId !== room.user_b) {
        return json({ error: "Active participant not found in this room." }, { status: 404 });
      }
      await db.batch(
        [
          {
            sql: `UPDATE rooms SET status = 'closed', closed_by = 'admin'
                  WHERE id = ? AND room_type = 'random' AND status = 'active'
                    AND (user_a = ? OR user_b = ?)`,
            args: [roomId, participantSessionId, participantSessionId],
          },
          {
            sql: `UPDATE room_members SET left_at = ?, disconnect_requested_at = NULL
                  WHERE room_id = ? AND left_at IS NULL`,
            args: [now, roomId],
          },
          { sql: "DELETE FROM messages WHERE room_id = ?", args: [roomId] },
          { sql: "DELETE FROM message_media WHERE room_id = ?", args: [roomId] },
          {
            sql: `DELETE FROM rooms
                  WHERE id = ? AND status = 'closed' AND closed_by = 'admin'`,
            args: [roomId],
          },
        ],
        "write"
      );
      return json({ status: "kicked" });
    }

    const kicked = await kickGroupParticipant(db, roomId, participantSessionId, now);
    if (!kicked) {
      return json({ error: "Active participant not found in this room." }, { status: 404 });
    }
    return json({ status: "kicked" });
  }

  return json({ error: "Unsupported room action." }, { status: 400 });
}
