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

const ALLOWED_REACTIONS = new Set(["👍", "❤️", "😂", "😮", "😢", "🔥"]);

async function readRoomAccess(db, roomId, sessionId) {
  const roomResult = await db.execute({
    sql: `SELECT id, room_type, status, user_a, user_b FROM rooms WHERE id = ?`,
    args: [roomId],
  });
  const room = roomResult.rows[0];
  if (!room) return { error: json({ error: "This chat has ended." }, { status: 404 }) };

  let allowed;
  if (room.room_type === "random") {
    allowed = room.user_a === sessionId || room.user_b === sessionId;
  } else {
    const member = await db.execute({
      sql: `SELECT 1 FROM room_members
            WHERE room_id = ? AND session_id = ? AND left_at IS NULL LIMIT 1`,
      args: [roomId, sessionId],
    });
    allowed = member.rows.length > 0;
  }
  if (!allowed) {
    return { error: json({ error: "You are not a participant in this chat." }, { status: 403 }) };
  }
  if (room.status !== "active") {
    return { error: json({ error: "This chat has ended." }, { status: 409 }) };
  }
  return { room };
}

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

  const limited = rateLimit(req, "message-action", 120, 60_000, sessionId);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);

  let payload;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const roomId = typeof payload.roomId === "string" ? payload.roomId : "";
  const messageId =
    typeof payload.messageId === "string" || typeof payload.messageId === "number"
      ? String(payload.messageId)
      : "";
  const action = typeof payload.action === "string" ? payload.action : "";
  const emoji = typeof payload.emoji === "string" ? payload.emoji : "";

  if (!roomId || roomId.length > 100) {
    return json({ error: "Invalid roomId." }, { status: 400 });
  }
  if (!messageId || messageId.length > 100) {
    return json({ error: "Invalid messageId." }, { status: 400 });
  }
  if (action !== "unsend" && action !== "react") {
    return json({ error: "Unknown action." }, { status: 400 });
  }
  if (action === "react" && !ALLOWED_REACTIONS.has(emoji)) {
    return json({ error: "That reaction is not supported." }, { status: 400 });
  }

  const db = getDb(env);
  const access = await readRoomAccess(db, roomId, sessionId);
  if (access.error) return access.error;

  const messageResult = await db.execute({
    sql: "SELECT id, sender_id, media_id FROM messages WHERE id = ? AND room_id = ?",
    args: [messageId, roomId],
  });
  const message = messageResult.rows[0];
  if (!message) return json({ error: "That message is no longer here." }, { status: 404 });

  if (action === "unsend") {
    if (message.sender_id !== sessionId) {
      return json({ error: "You can only unsend your own messages." }, { status: 403 });
    }
    const statements = [
      { sql: "DELETE FROM message_reactions WHERE message_id = ?", args: [messageId] },
    ];
    if (message.media_id) {
      statements.push({
        sql: "DELETE FROM message_media WHERE id = ?",
        args: [message.media_id],
      });
    }
    statements.push({
      sql: "DELETE FROM messages WHERE id = ? AND room_id = ? AND sender_id = ?",
      args: [messageId, roomId, sessionId],
    });
    await db.batch(statements, "write");
    return json({ status: "unsent" });
  }

  const existing = await db.execute({
    sql: "SELECT emoji FROM message_reactions WHERE message_id = ? AND session_id = ?",
    args: [messageId, sessionId],
  });

  if (existing.rows[0]?.emoji === emoji) {
    await db.execute({
      sql: "DELETE FROM message_reactions WHERE message_id = ? AND session_id = ?",
      args: [messageId, sessionId],
    });
  } else {
    await db.execute({
      sql: `INSERT INTO message_reactions (message_id, room_id, session_id, emoji, created_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(message_id, session_id)
            DO UPDATE SET emoji = excluded.emoji, created_at = excluded.created_at`,
      args: [messageId, roomId, sessionId, emoji, Date.now()],
    });
  }

  return json({ status: "ok" });
}
