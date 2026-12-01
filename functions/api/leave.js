import { getDb } from "../_shared/_db.js";

export async function onRequest({ request: req, env }) {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  let payload;
  try {
    payload = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const { sessionId, roomId = null } = payload;
  if (
    typeof sessionId !== "string" ||
    !sessionId ||
    (roomId !== null && typeof roomId !== "string")
  ) {
    return Response.json({ error: "sessionId required" }, { status: 400 });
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
        sql: `DELETE FROM messages
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND room_type = 'group'
                    AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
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
        sql: `DELETE FROM messages
              WHERE room_id = ?
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND status = 'closed' AND closed_by = ?
                )`,
        args: [roomId, roomId, sessionId],
      });
    }
  }

  await db.batch(statements, "write");
  return Response.json({ status: "left" });
};