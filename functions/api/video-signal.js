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

const SIGNAL_TTL_MS = 120_000;
const SIGNAL_PAGE_SIZE = 200;
const MAX_PAYLOAD_LENGTH = 12_000;
const ALLOWED_KINDS = new Set(["hello", "offer", "answer", "ice", "hangup"]);

async function hasSignalTable(db) {
  try {
    const result = await db.execute({
      sql: "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'video_signals' LIMIT 1",
      args: [],
    });
    return result.rows.length > 0;
  } catch {
    return false;
  }
}

async function readRoomAccess(db, roomId, sessionId) {
  const roomResult = await db.execute({
    sql: `SELECT id, room_type, status, user_a, user_b, video_enabled FROM rooms WHERE id = ?`,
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
  if (room.room_type !== "random" && Number(room.video_enabled) !== 1) {
    return { error: json({ error: "Video is not enabled in this room." }, { status: 403 }) };
  }
  if (room.status !== "active") {
    return { error: json({ error: "This chat has ended." }, { status: 409 }) };
  }

  return { room };
}

export async function onRequest({ request: req, env }) {
  if (req.method !== "GET" && req.method !== "POST") {
    return methodNotAllowed("GET, POST");
  }

  const session = readSession(req, env);
  if (!session) {
    return json({ error: "A secure session is required. Reload the page." }, { status: 401 });
  }
  const sessionId = session.sessionId;

  if (req.method === "GET") {
    const limited = rateLimit(req, "video-signal-read", 180, 60_000, sessionId);
    if (!limited.ok) return tooManyRequests(limited.retryAfter);

    const url = new URL(req.url);
    const roomId = url.searchParams.get("roomId") || "";
    const afterRaw = Number(url.searchParams.get("after") || "0");
    const after = Number.isFinite(afterRaw) && afterRaw > 0 ? afterRaw : 0;

    if (!roomId || roomId.length > 100) {
      return json({ error: "A valid roomId is required." }, { status: 400 });
    }

    const db = getDb(env);
    if (!(await hasSignalTable(db))) {
      return json(
        { error: "Video calling is not enabled yet. Apply migration 014_video_calls.sql." },
        { status: 503 }
      );
    }

    const access = await readRoomAccess(db, roomId, sessionId);
    if (access.error) return access.error;

    // Cheap cursor read so a restarted call can skip signals that belong to a
    // previous call. Replaying old offers and hangups tears down fresh peer
    // connections and leaves the remote video blank.
    if (url.searchParams.get("cursor") === "1") {
      const cursorResult = await db.execute({
        sql: "SELECT MAX(id) AS max_id FROM video_signals WHERE room_id = ?",
        args: [roomId],
      });
      return json({ cursor: Number(cursorResult.rows[0]?.max_id) || 0 });
    }

    const result = await db.execute({
      sql: `SELECT id, from_session, kind, payload, created_at FROM video_signals
            WHERE room_id = ? AND id > ? AND from_session <> ?
              AND (to_session IS NULL OR to_session = ?)
            ORDER BY id ASC LIMIT ?`,
      args: [roomId, after, sessionId, sessionId, SIGNAL_PAGE_SIZE],
    });

    return json({
      signals: result.rows.map((row) => ({
        id: Number(row.id),
        from: row.from_session,
        kind: row.kind,
        payload: row.payload || null,
      })),
    });
  }

  const originError = rejectCrossOrigin(req);
  if (originError) return originError;
  const contentTypeError = requireJson(req);
  if (contentTypeError) return contentTypeError;
  const bodySizeError = requireBodySize(req);
  if (bodySizeError) return bodySizeError;

  const limited = rateLimit(req, "video-signal-write", 240, 60_000, sessionId);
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
  const target = typeof payload.to === "string" && payload.to ? payload.to : null;
  const kind = typeof payload.kind === "string" ? payload.kind : "";
  const body = typeof payload.payload === "string" ? payload.payload : null;

  if (!roomId || roomId.length > 100) {
    return json({ error: "A valid roomId is required." }, { status: 400 });
  }
  if (!ALLOWED_KINDS.has(kind)) {
    return json({ error: "Unsupported signal kind." }, { status: 400 });
  }
  if (target && target.length > 100) {
    return json({ error: "Invalid target." }, { status: 400 });
  }
  if (body && body.length > MAX_PAYLOAD_LENGTH) {
    return json({ error: "Signal payload is too large." }, { status: 413 });
  }

  const db = getDb(env);
  if (!(await hasSignalTable(db))) {
    return json(
      { error: "Video calling is not enabled yet. Apply migration 014_video_calls.sql." },
      { status: 503 }
    );
  }

  const access = await readRoomAccess(db, roomId, sessionId);
  if (access.error) return access.error;

  const now = Date.now();
  await db.execute({
    sql: `INSERT INTO video_signals (room_id, from_session, to_session, kind, payload, created_at)
          VALUES (?, ?, ?, ?, ?, ?)`,
    args: [roomId, sessionId, target, kind, body, now],
  });

  await db.execute({
    sql: "DELETE FROM video_signals WHERE room_id = ? AND created_at < ?",
    args: [roomId, now - SIGNAL_TTL_MS],
  });

  return json({ ok: true });
}
