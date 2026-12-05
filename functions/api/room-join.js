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

const GROUP_CAPACITY = 10;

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

  const limitedBySession = rateLimit(req, "room-join", 15, 60_000, sessionId);
  if (!limitedBySession.ok) return tooManyRequests(limitedBySession.retryAfter);
  const limitedByIp = rateLimit(req, "room-join-ip", 30, 60_000);
  if (!limitedByIp.ok) return tooManyRequests(limitedByIp.retryAfter);

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!/^\d{8}$/.test(code)) {
    return json({ error: "Enter a valid 8-digit room code." }, { status: 400 });
  }

  const db = getDb(env);
  const roomResult = await db.execute({
    sql: `SELECT id, name, code, status, host_session_id, locked, video_enabled FROM rooms
          WHERE room_type = 'group' AND code = ? LIMIT 1`,
    args: [code],
  });
  if (roomResult.rows.length === 0 || roomResult.rows[0].status !== "active") {
    return json({ error: "Room not found or no longer active." }, { status: 404 });
  }

  const room = roomResult.rows[0];

  if (room.host_session_id === null) {
    if (Number(room.locked) === 1) {
      return json(
        {
          error: "This room is locked. Ask the host to unlock it.",
          code: "room_locked",
        },
        { status: 409 }
      );
    }
    const now = Date.now();
    try {
      const results = await db.batch(
        [
          {
            sql: `UPDATE rooms SET host_session_id = ?
                  WHERE id = ? AND room_type = 'group'
                    AND status = 'active' AND host_session_id IS NULL AND locked = 0`,
            args: [sessionId, room.id],
          },
          {
            sql: `INSERT INTO room_members (room_id, session_id, joined_at, last_seen, left_at)
                  SELECT ?, ?, ?, ?, NULL
                  WHERE EXISTS (
                    SELECT 1 FROM rooms
                    WHERE id = ? AND status = 'active' AND host_session_id = ?
                      AND locked = 0
                  )
                  ON CONFLICT(room_id, session_id)
                  DO UPDATE SET joined_at = excluded.joined_at,
                                last_seen = excluded.last_seen,
                                disconnect_requested_at = NULL,
                                left_at = NULL
                  RETURNING session_id`,
            args: [room.id, sessionId, now, now, room.id, sessionId],
          },
        ],
        "write"
      );
      if (results[1].rows.length > 0) {
        const countResult = await db.execute({
          sql: `SELECT COUNT(*) AS count FROM room_members
                WHERE room_id = ? AND left_at IS NULL`,
          args: [room.id],
        });
        return json({
          status: "joined",
          roomId: room.id,
          name: room.name,
          code: room.code,
          participantCount: Number(countResult.rows[0].count),
          isHost: true,
          videoEnabled: Number(room.video_enabled) === 1,
        });
      }
    } catch (error) {
      if (String(error.message).includes("group room is full")) {
        return json(
          { error: `This room is full (maximum ${GROUP_CAPACITY} people).` },
          { status: 409 }
        );
      }
      throw error;
    }
  }

  const existing = await db.execute({
    sql: `SELECT left_at FROM room_members
          WHERE room_id = ? AND session_id = ? LIMIT 1`,
    args: [room.id, sessionId],
  });

  if (existing.rows.length > 0 && existing.rows[0].left_at === null) {
    const updated = await db.execute({
      sql: `UPDATE room_members SET last_seen = ?, disconnect_requested_at = NULL
            WHERE room_id = ? AND session_id = ? AND left_at IS NULL
              AND EXISTS (
                SELECT 1 FROM rooms WHERE id = ? AND status = 'active'
              )
            RETURNING session_id`,
      args: [Date.now(), room.id, sessionId, room.id],
    });
    if (updated.rows.length === 0) {
      return json({ error: "Room not found or no longer active." }, { status: 404 });
    }
  } else if (room.host_session_id === sessionId) {
    const now = Date.now();
    try {
      await db.execute({
        sql: `INSERT INTO room_members (room_id, session_id, joined_at, last_seen, left_at)
              SELECT ?, ?, ?, ?, NULL
              WHERE EXISTS (
                SELECT 1 FROM rooms WHERE id = ? AND status = 'active'
                  AND host_session_id = ?
              )
              ON CONFLICT(room_id, session_id)
              DO UPDATE SET joined_at = excluded.joined_at,
                            last_seen = excluded.last_seen,
                            disconnect_requested_at = NULL,
                            left_at = NULL`,
        args: [room.id, sessionId, now, now, room.id, sessionId],
      });
    } catch (error) {
      if (String(error.message).includes("group room is full")) {
        return json(
          { error: `This room is full (maximum ${GROUP_CAPACITY} people).` },
          { status: 409 }
        );
      }
      throw error;
    }
  } else {
    if (Number(room.locked) === 1) {
      return json(
        {
          error: "This room is locked. Ask the host to unlock it.",
          code: "room_locked",
        },
        { status: 409 }
      );
    }
    const now = Date.now();
    const requestResult = await db.execute({
      sql: `INSERT INTO room_join_requests
              (room_id, session_id, status, created_at, last_seen)
            SELECT ?, ?, 'pending', ?, ?
            WHERE EXISTS (
              SELECT 1 FROM rooms
              WHERE id = ? AND status = 'active' AND locked = 0
            )
            ON CONFLICT(room_id, session_id)
            DO UPDATE SET status = 'pending', created_at = excluded.created_at,
                          last_seen = excluded.last_seen, decided_at = NULL
            RETURNING session_id`,
      args: [room.id, sessionId, now, now, room.id],
    });
    if (requestResult.rows.length === 0) {
      const currentRoom = await db.execute({
        sql: "SELECT status, locked FROM rooms WHERE id = ?",
        args: [room.id],
      });
      if (
        currentRoom.rows[0]?.status === "active" &&
        Number(currentRoom.rows[0].locked) === 1
      ) {
        return json(
          {
            error: "This room is locked. Ask the host to unlock it.",
            code: "room_locked",
          },
          { status: 409 }
        );
      }
      return json({ error: "This room is locked or no longer active." }, { status: 409 });
    }
    return json({
      status: "pending",
      roomId: room.id,
      name: room.name,
      code: room.code,
      isHost: false,
    });
  }

  const countResult = await db.execute({
    sql: `SELECT COUNT(*) AS count FROM room_members
          WHERE room_id = ? AND left_at IS NULL`,
    args: [room.id],
  });

  return json({
    status: "joined",
    roomId: room.id,
    name: room.name,
    code: room.code,
    participantCount: Number(countResult.rows[0].count),
    isHost: room.host_session_id === sessionId,
    videoEnabled: Number(room.video_enabled) === 1,
  });
}
