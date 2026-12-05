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

const ACTIONS = new Set([
  "video-on",
  "video-off",
  "mute",
  "unmute",
  "mute-all",
  "unmute-all",
  "camera-off",
  "camera-on",
]);

const TARGET_ACTIONS = new Set(["mute", "unmute", "camera-off", "camera-on"]);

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

  const limited = rateLimit(req, "room-video-control", 30, 60_000, sessionId);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);
  const limitedByIp = rateLimit(req, "room-video-control-ip", 60, 60_000);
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

  const roomId = typeof body.roomId === "string" ? body.roomId : "";
  const action = typeof body.action === "string" ? body.action : "";
  const participantSessionId =
    typeof body.participantSessionId === "string" ? body.participantSessionId : "";

  if (!roomId || roomId.length > 100 || !ACTIONS.has(action)) {
    return json({ error: "Invalid video control action." }, { status: 400 });
  }
  if (TARGET_ACTIONS.has(action)) {
    if (
      !participantSessionId ||
      participantSessionId.length > 80 ||
      participantSessionId === sessionId
    ) {
      return json({ error: "Choose another participant for that action." }, { status: 400 });
    }
  }

  const db = getDb(env);
  const hostResult = await db.execute({
    sql: `SELECT id FROM rooms
          WHERE id = ? AND room_type = 'group' AND status = 'active'
            AND host_session_id = ?
          LIMIT 1`,
    args: [roomId, sessionId],
  });
  if (hostResult.rows.length === 0) {
    return json({ error: "Only the active room host can control video." }, { status: 403 });
  }

  if (action === "video-on" || action === "video-off") {
    await db.batch(
      [
        {
          sql: "UPDATE rooms SET video_enabled = ? WHERE id = ? AND status = 'active'",
          args: [action === "video-on" ? 1 : 0, roomId],
        },
        {
          // A fresh permission resets old camera blocks.
          sql: `UPDATE room_members SET camera_blocked = 0
                WHERE room_id = ? AND left_at IS NULL`,
          args: [roomId],
        },
      ],
      "write"
    );
    return json({ status: action === "video-on" ? "video-on" : "video-off" });
  }

  if (action === "mute-all" || action === "unmute-all") {
    await db.execute({
      sql: `UPDATE room_members SET mic_blocked = ?
            WHERE room_id = ? AND left_at IS NULL AND session_id <> ?`,
      args: [action === "mute-all" ? 1 : 0, roomId, sessionId],
    });
    return json({ status: action });
  }

  const column = action === "mute" || action === "unmute" ? "mic_blocked" : "camera_blocked";
  const value = action === "mute" || action === "camera-off" ? 1 : 0;
  const updated = await db.execute({
    sql: `UPDATE room_members SET ${column} = ?
          WHERE room_id = ? AND session_id = ? AND left_at IS NULL
          RETURNING session_id`,
    args: [value, roomId, participantSessionId],
  });
  if (updated.rows.length === 0) {
    return json({ error: "That participant is no longer in the room." }, { status: 404 });
  }

  return json({ status: action });
}
