import { getDb } from "../_shared/_db.js";
import { createRoomCode } from "../_shared/_rooms.js";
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

const MAX_ACTIVE_ROOMS_PER_SESSION = 5;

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

  const limitedBySession = rateLimit(req, "room-create", 5, 60_000, sessionId);
  if (!limitedBySession.ok) return tooManyRequests(limitedBySession.retryAfter);
  const limitedByIp = rateLimit(req, "room-create-ip", 10, 60_000);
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

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 2 || name.length > 60) {
    return json({ error: "Room name must be between 2 and 60 characters." }, {
      status: 400,
    });
  }

  // New rooms get video by default, like a Meet link; the host can switch it
  // off from the room controls afterwards.
  const videoEnabled = body.videoEnabled === false ? 0 : 1;

  const db = getDb(env);
  const activeRooms = await db.execute({
    sql: `SELECT COUNT(*) AS count FROM rooms
          WHERE room_type = 'group' AND status = 'active' AND user_a = ?`,
    args: [sessionId],
  });
  if (Number(activeRooms.rows[0]?.count || 0) >= MAX_ACTIVE_ROOMS_PER_SESSION) {
    return json(
      { error: `You already have ${MAX_ACTIVE_ROOMS_PER_SESSION} active rooms. Close one first.` },
      { status: 409 }
    );
  }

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
                     host_session_id, video_enabled)
                  VALUES (?, ?, '', 'active', ?, 'group', ?, ?, ?, ?)`,
            args: [roomId, sessionId, now, name, code, sessionId, videoEnabled],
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

      return json(
        {
          status: "created",
          room: {
            id: roomId,
            name,
            code,
            type: "group",
            participantCount: 1,
            isHost: true,
            videoEnabled: videoEnabled === 1,
          },
        },
        { status: 201 }
      );
    } catch (error) {
      if (String(error.message).includes("rooms.code")) continue;
      throw error;
    }
  }

  return json({ error: "Could not generate a unique room code." }, { status: 503 });
}
