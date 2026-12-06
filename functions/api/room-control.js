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
  "audio-lock",
  "audio-unlock",
  "chat-lock",
  "chat-unlock",
  "mute",
  "unmute",
  "mute-all",
  "unmute-all",
  "camera-off",
  "camera-on",
  "cohost-add",
  "cohost-remove",
  "make-host",
]);

const TARGET_ACTIONS = new Set([
  "mute",
  "unmute",
  "camera-off",
  "camera-on",
  "cohost-add",
  "cohost-remove",
  "make-host",
]);

// Only the room owner can hand out co-host rights, change who owns the room,
// or switch the room-wide video feature on or off.
const HOST_ONLY_ACTIONS = new Set([
  "video-on",
  "video-off",
  "cohost-add",
  "cohost-remove",
  "make-host",
]);

const MAX_COHOSTS = 25;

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

  const limited = rateLimit(req, "room-control", 40, 60_000, sessionId);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);
  const limitedByIp = rateLimit(req, "room-control-ip", 80, 60_000);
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
    return json({ error: "Invalid room control action." }, { status: 400 });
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
  const roomResult = await db.execute({
    sql: `SELECT id, host_session_id FROM rooms
          WHERE id = ? AND room_type = 'group' AND status = 'active'
          LIMIT 1`,
    args: [roomId],
  });
  const room = roomResult.rows[0];
  if (!room) {
    return json({ error: "Only the room host can control this room." }, { status: 403 });
  }

  const isHost = room.host_session_id === sessionId;
  let isCohost = false;
  if (!isHost) {
    const memberResult = await db.execute({
      sql: `SELECT is_cohost FROM room_members
            WHERE room_id = ? AND session_id = ? AND left_at IS NULL LIMIT 1`,
      args: [roomId, sessionId],
    });
    isCohost = Number(memberResult.rows[0]?.is_cohost) === 1;
  }

  if (!isHost && !(isCohost && !HOST_ONLY_ACTIONS.has(action))) {
    return json({ error: "Only the room host can do that." }, { status: 403 });
  }

  if (action === "video-on" || action === "video-off") {
    const nextEnabled = action === "video-on";
    await db.batch(
      [
        {
          sql: "UPDATE rooms SET video_enabled = ? WHERE id = ? AND status = 'active'",
          args: [nextEnabled ? 1 : 0, roomId],
        },
        {
          // Re-enabling video lets every participant's camera start from a
          // clean slate; turning it off clears any per-member camera blocks.
          sql: `UPDATE room_members SET camera_blocked = 0
                WHERE room_id = ? AND left_at IS NULL`,
          args: [roomId],
        },
      ],
      "write"
    );
    return json({ status: action });
  }

  if (action === "audio-lock" || action === "mute-all") {
    await db.batch(
      [
        {
          sql: "UPDATE rooms SET audio_locked = 1 WHERE id = ? AND status = 'active'",
          args: [roomId],
        },
        {
          sql: `UPDATE room_members SET mic_blocked = 1
                WHERE room_id = ? AND left_at IS NULL AND session_id <> ?`,
          args: [roomId, sessionId],
        },
      ],
      "write"
    );
    return json({ status: action });
  }

  if (action === "audio-unlock" || action === "unmute-all") {
    await db.batch(
      [
        {
          sql: "UPDATE rooms SET audio_locked = 0 WHERE id = ? AND status = 'active'",
          args: [roomId],
        },
        {
          sql: `UPDATE room_members SET mic_blocked = 0
                WHERE room_id = ? AND left_at IS NULL`,
          args: [roomId],
        },
      ],
      "write"
    );
    return json({ status: action });
  }

  if (action === "chat-lock" || action === "chat-unlock") {
    await db.execute({
      sql: "UPDATE rooms SET chat_locked = ? WHERE id = ? AND status = 'active'",
      args: [action === "chat-lock" ? 1 : 0, roomId],
    });
    return json({ status: action });
  }

  if (action === "cohost-add") {
    const countResult = await db.execute({
      sql: `SELECT COUNT(*) AS count FROM room_members
            WHERE room_id = ? AND left_at IS NULL AND is_cohost = 1`,
      args: [roomId],
    });
    if (Number(countResult.rows[0]?.count || 0) >= MAX_COHOSTS) {
      return json({ error: `A room can have at most ${MAX_COHOSTS} co-hosts.` }, {
        status: 409,
      });
    }
  }

  if (action === "make-host") {
    // Ownership moves to the new host; the previous owner stays as a co-host.
    await db.batch(
      [
        {
          sql: "UPDATE rooms SET host_session_id = ? WHERE id = ? AND status = 'active'",
          args: [participantSessionId, roomId],
        },
        {
          sql: `UPDATE room_members SET is_cohost = 1
                WHERE room_id = ? AND session_id = ?`,
          args: [roomId, sessionId],
        },
        {
          sql: `UPDATE room_members SET is_cohost = 0
                WHERE room_id = ? AND session_id = ?`,
          args: [roomId, participantSessionId],
        },
      ],
      "write"
    );
    return json({ status: "make-host" });
  }

  if (action === "cohost-add" || action === "cohost-remove") {
    const updated = await db.execute({
      sql: `UPDATE room_members SET is_cohost = ?
            WHERE room_id = ? AND session_id = ? AND left_at IS NULL
            RETURNING session_id`,
      args: [action === "cohost-add" ? 1 : 0, roomId, participantSessionId],
    });
    if (updated.rows.length === 0) {
      return json({ error: "That participant is no longer in the room." }, { status: 404 });
    }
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
