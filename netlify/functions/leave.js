import { getDb } from "./_db.js";

export default async (req) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const { sessionId, roomId = null } = await req.json();
  if (
    typeof sessionId !== "string" ||
    !sessionId ||
    (roomId !== null && typeof roomId !== "string")
  ) {
    return Response.json({ error: "sessionId required" }, { status: 400 });
  }

  const statements = [
    {
      sql: "DELETE FROM waiting_users WHERE session_id = ?",
      args: [sessionId],
    },
  ];

  if (roomId) {
    statements.push({
      sql: `UPDATE rooms
            SET status = 'closed', closed_by = ?
            WHERE id = ? AND status = 'active'
              AND (user_a = ? OR user_b = ?)`,
      args: [sessionId, roomId, sessionId, sessionId],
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

  await getDb().batch(statements, "write");
  return Response.json({ status: "left" });
};