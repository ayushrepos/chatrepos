import { getDb } from "../_shared/_db.js";
import { hasAdminSession } from "../_shared/_admin.js";

export async function onRequest({ request: req, env }) {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  if (!hasAdminSession(req, env)) {
    return Response.json({ error: "Admin authentication required." }, { status: 401 });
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

  if (typeof body.roomId !== "string" || body.action !== "close") {
    return Response.json({ error: "A roomId and close action are required." }, { status: 400 });
  }

  const now = Date.now();
  await getDb(env).batch(
    [
      {
        sql: `UPDATE rooms
              SET status = 'closed', closed_by = 'admin'
              WHERE id = ? AND status = 'active'`,
        args: [body.roomId],
      },
      {
        sql: `UPDATE room_members SET left_at = ?
              WHERE room_id = ? AND left_at IS NULL`,
        args: [now, body.roomId],
      },
      {
        sql: "DELETE FROM messages WHERE room_id = ?",
        args: [body.roomId],
      },
    ],
    "write"
  );

  return Response.json({ status: "closed" });
};
