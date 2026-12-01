import { getDb } from "../_shared/_db.js";

export async function onRequest({ request: req, env }) {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const { sessionId } = await req.json();
  if (!sessionId || typeof sessionId !== "string") {
    return Response.json({ error: "sessionId required" }, { status: 400 });
  }

  const db = getDb(env);
  const now = Date.now();

  await db.execute({
    sql: "DELETE FROM waiting_users WHERE created_at < ?",
    args: [now - 120_000],
  });

  const existing = await db.execute({
    sql: `SELECT id, user_a, user_b FROM rooms
          WHERE status = 'active' AND room_type = 'random'
            AND (user_a = ? OR user_b = ?)
          LIMIT 1`,
    args: [sessionId, sessionId],
  });

  if (existing.rows.length > 0) {
    const r = existing.rows[0];
    return Response.json({
      status: "matched",
      roomId: r.id,
      partnerId: r.user_a === sessionId ? r.user_b : r.user_a,
    });
  }

  const candidate = await db.execute({
    sql: `SELECT session_id FROM waiting_users
          WHERE session_id != ?
          ORDER BY created_at ASC LIMIT 1`,
    args: [sessionId],
  });

  if (candidate.rows.length > 0) {
    const partnerId = candidate.rows[0].session_id;
    const roomId = crypto.randomUUID();

    await db.batch(
      [
        {
          sql: "DELETE FROM waiting_users WHERE session_id = ? OR session_id = ?",
          args: [partnerId, sessionId],
        },
        {
          sql: `INSERT INTO rooms (id, user_a, user_b, status, created_at, room_type)
                VALUES (?, ?, ?, 'active', ?, 'random')`,
          args: [roomId, partnerId, sessionId, now],
        },
      ],
      "write"
    );

    return Response.json({ status: "matched", roomId, partnerId });
  }

  await db.execute({
    sql: `INSERT INTO waiting_users (session_id, created_at)
          VALUES (?, ?)
          ON CONFLICT(session_id) DO UPDATE SET created_at = excluded.created_at`,
    args: [sessionId, now],
  });

  return Response.json({ status: "waiting" });
};