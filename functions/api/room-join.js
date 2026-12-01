import { getDb } from "../_shared/_db.js";

const GROUP_CAPACITY = 10;

export async function onRequest({ request: req, env }) {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!sessionId || sessionId.length > 80 || !/^\d{8}$/.test(code)) {
    return Response.json({ error: "Enter a valid 8-digit room code." }, { status: 400 });
  }

  const db = getDb(env);
  const roomResult = await db.execute({
    sql: `SELECT id, name, code, status, host_session_id FROM rooms
          WHERE room_type = 'group' AND code = ? LIMIT 1`,
    args: [code],
  });
  if (roomResult.rows.length === 0 || roomResult.rows[0].status !== "active") {
    return Response.json({ error: "Room not found or no longer active." }, { status: 404 });
  }

  const room = roomResult.rows[0];
  if (room.host_session_id === null) {
    const now = Date.now();
    try {
      const results = await db.batch(
        [
          {
            sql: `UPDATE rooms SET host_session_id = ?
                  WHERE id = ? AND room_type = 'group'
                    AND status = 'active' AND host_session_id IS NULL`,
            args: [sessionId, room.id],
          },
          {
            sql: `INSERT INTO room_members (room_id, session_id, joined_at, last_seen, left_at)
                  SELECT ?, ?, ?, ?, NULL
                  WHERE EXISTS (
                    SELECT 1 FROM rooms
                    WHERE id = ? AND status = 'active' AND host_session_id = ?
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
        return Response.json({
          status: "joined",
          roomId: room.id,
          name: room.name,
          code: room.code,
          participantCount: Number(countResult.rows[0].count),
          hostSessionId: sessionId,
        });
      }
    } catch (error) {
      if (String(error.message).includes("group room is full")) {
        return Response.json(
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
      return Response.json({ error: "Room not found or no longer active." }, { status: 404 });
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
        return Response.json(
          { error: `This room is full (maximum ${GROUP_CAPACITY} people).` },
          { status: 409 }
        );
      }
      throw error;
    }
  } else {
    const now = Date.now();
    await db.execute({
      sql: `INSERT INTO room_join_requests (room_id, session_id, status, created_at)
            SELECT ?, ?, 'pending', ?
            WHERE EXISTS (
              SELECT 1 FROM rooms WHERE id = ? AND status = 'active'
            )
            ON CONFLICT(room_id, session_id)
            DO UPDATE SET status = 'pending', created_at = excluded.created_at,
                          decided_at = NULL`,
      args: [room.id, sessionId, now, room.id],
    });
    return Response.json({
      status: "pending",
      roomId: room.id,
      name: room.name,
      code: room.code,
      hostSessionId: room.host_session_id,
    });
  }

  const countResult = await db.execute({
    sql: `SELECT COUNT(*) AS count FROM room_members
          WHERE room_id = ? AND left_at IS NULL`,
    args: [room.id],
  });

  return Response.json({
    status: "joined",
    roomId: room.id,
    name: room.name,
    code: room.code,
    participantCount: Number(countResult.rows[0].count),
    hostSessionId: room.host_session_id,
  });
};
