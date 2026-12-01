import { getDb } from "../_shared/_db.js";
import { createRoomCode } from "../_shared/_rooms.js";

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
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!sessionId || sessionId.length > 80) {
    return Response.json({ error: "A valid session is required." }, { status: 400 });
  }
  if (name.length < 2 || name.length > 60) {
    return Response.json({ error: "Room name must be between 2 and 60 characters." }, {
      status: 400,
    });
  }

  const db = getDb(env);
  const roomId = crypto.randomUUID();
  const now = Date.now();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = createRoomCode();
    try {
      await db.batch(
        [
          {
            sql: `INSERT INTO rooms
                    (id, user_a, user_b, status, created_at, room_type, name, code,
                     host_session_id)
                  VALUES (?, ?, '', 'active', ?, 'group', ?, ?, ?)`,
            args: [roomId, sessionId, now, name, code, sessionId],
          },
          {
            sql: `INSERT INTO room_members
                    (room_id, session_id, joined_at, last_seen, left_at)
                  VALUES (?, ?, ?, ?, NULL)`,
            args: [roomId, sessionId, now, now],
          },
        ],
        "write"
      );

      return Response.json(
        {
          status: "created",
          room: {
            id: roomId,
            name,
            code,
            type: "group",
            participantCount: 1,
            hostSessionId: sessionId,
          },
        },
        { status: 201 }
      );
    } catch (error) {
      if (String(error.message).includes("rooms.code")) continue;
      throw error;
    }
  }

  return Response.json({ error: "Could not generate a unique room code." }, { status: 503 });
};
