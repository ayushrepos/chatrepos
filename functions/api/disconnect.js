import { getDb } from "../_shared/_db.js";
import { DISCONNECT_GRACE_MS, finalizeInactiveMembers } from "../_shared/_presence.js";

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

  const { roomId, sessionId, clientId } = payload;
  if (
    typeof roomId !== "string" ||
    !roomId ||
    typeof sessionId !== "string" ||
    !sessionId ||
    typeof clientId !== "string" ||
    !clientId ||
    roomId.length > 100 ||
    sessionId.length > 80 ||
    clientId.length > 80
  ) {
    return Response.json({ error: "roomId, sessionId, and clientId are required." }, {
      status: 400,
    });
  }

  const db = getDb(env);
  const now = Date.now();
  await db.execute({
    sql: `UPDATE room_members SET disconnect_requested_at = ?
          WHERE room_id = ? AND session_id = ? AND client_id = ?
            AND left_at IS NULL
            AND EXISTS (
              SELECT 1 FROM rooms WHERE id = ? AND status = 'active'
            )`,
    args: [now, roomId, sessionId, clientId, roomId],
  });

  await new Promise((resolve) => setTimeout(resolve, DISCONNECT_GRACE_MS));
  await finalizeInactiveMembers(db, roomId, Date.now());

  return new Response(null, { status: 204 });
};
