import { getDb } from "../_shared/_db.js";
import { readSession } from "../_shared/_session.js";
import {
  json,
  methodNotAllowed,
  rateLimit,
  rejectCrossOrigin,
  requireBodySize,
  securityHeaders,
  text,
  tooManyRequests,
} from "../_shared/_security.js";

const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);
const VOICE_TYPES = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/aac",
  "audio/mpeg",
  "audio/wav",
]);

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_VOICE_BYTES = 4 * 1024 * 1024;
const MAX_UPLOAD_BYTES = Math.max(MAX_IMAGE_BYTES, MAX_VOICE_BYTES);
const MAX_DURATION_MS = 180_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cleanHeader(value) {
  return String(value || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
}

function validateMime(kind, mimeType) {
  if (kind === "image") return IMAGE_TYPES.has(mimeType);
  if (kind === "voice") return VOICE_TYPES.has(mimeType);
  return false;
}

function parseDuration(value) {
  const duration = Number(value);
  if (!Number.isFinite(duration) || duration <= 0) return null;
  return Math.min(Math.round(duration), MAX_DURATION_MS);
}

async function readRoomAccess(db, roomId, sessionId) {
  const roomResult = await db.execute({
    sql: `SELECT id, room_type, status, user_a, user_b FROM rooms WHERE id = ?`,
    args: [roomId],
  });
  const room = roomResult.rows[0];
  if (!room) return { room: null, allowed: false };

  if (room.room_type === "group") {
    const member = await db.execute({
      sql: `SELECT 1 FROM room_members
            WHERE room_id = ? AND session_id = ? AND left_at IS NULL LIMIT 1`,
      args: [roomId, sessionId],
    });
    return { room, allowed: member.rows.length > 0 };
  }

  return {
    room,
    allowed: sessionId === room.user_a || sessionId === room.user_b,
  };
}

function mediaResponse(row) {
  return new Response(row.data, {
    status: 200,
    headers: securityHeaders({
      "Content-Type": row.mime_type,
      "Content-Length": String(row.byte_size),
      "Content-Disposition": "inline",
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    }),
  });
}

export async function onRequest({ request: req, env }) {
  const session = readSession(req, env);
  if (!session) {
    return json({ error: "A secure session is required. Reload the page." }, { status: 401 });
  }
  const sessionId = session.sessionId;
  const db = getDb(env);
  const url = new URL(req.url);

  if (req.method === "GET") {
    const limited = rateLimit(req, "media-read", 240, 60_000, sessionId);
    if (!limited.ok) return tooManyRequests(limited.retryAfter);

    const id = url.searchParams.get("id") || "";
    if (!UUID_PATTERN.test(id)) {
      return json({ error: "A valid media id is required." }, { status: 400 });
    }

    const result = await db.execute({
      sql: `SELECT id, room_id, mime_type, byte_size, data
            FROM message_media WHERE id = ? LIMIT 1`,
      args: [id],
    });
    const media = result.rows[0];
    if (!media) return text("Not Found", 404);

    const access = await readRoomAccess(db, media.room_id, sessionId);
    if (!access.room || !access.allowed) {
      return json({ error: "Forbidden" }, { status: 403 });
    }

    return mediaResponse(media);
  }

  if (req.method === "POST") {
    const originError = rejectCrossOrigin(req);
    if (originError) return originError;

    const bodySizeError = requireBodySize(req, MAX_UPLOAD_BYTES + 4096);
    if (bodySizeError) return bodySizeError;

    const limitedBySession = rateLimit(req, "media-upload", 24, 60_000, sessionId);
    if (!limitedBySession.ok) return tooManyRequests(limitedBySession.retryAfter);
    const limitedByIp = rateLimit(req, "media-upload-ip", 80, 60_000);
    if (!limitedByIp.ok) return tooManyRequests(limitedByIp.retryAfter);

    const roomId = url.searchParams.get("roomId") || "";
    const kind = url.searchParams.get("kind") || "";
    const mimeType = cleanHeader(req.headers.get("content-type"));

    if (!roomId || roomId.length > 100) {
      return json({ error: "A valid roomId is required." }, { status: 400 });
    }
    if (kind !== "image" && kind !== "voice") {
      return json({ error: "Media kind must be image or voice." }, { status: 400 });
    }
    if (!validateMime(kind, mimeType)) {
      return text("Unsupported Media Type", 415);
    }

    const access = await readRoomAccess(db, roomId, sessionId);
    if (!access.room || access.room.status !== "active" || !access.allowed) {
      return json({ error: "This conversation is not available." }, { status: 403 });
    }

    const bytes = new Uint8Array(await req.arrayBuffer());
    const maxBytes = kind === "image" ? MAX_IMAGE_BYTES : MAX_VOICE_BYTES;
    if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) {
      return text("Payload Too Large", 413);
    }

    const now = Date.now();
    const id = crypto.randomUUID();
    const durationMs = kind === "voice" ? parseDuration(url.searchParams.get("durationMs")) : null;

    await db.execute({
      sql: `INSERT INTO message_media (
              id, room_id, sender_session_id, kind, mime_type, byte_size,
              duration_ms, data, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        roomId,
        sessionId,
        kind,
        mimeType,
        bytes.byteLength,
        durationMs,
        bytes,
        now,
      ],
    });

    return json(
      {
        media: {
          id,
          kind,
          mimeType,
          byteSize: bytes.byteLength,
          durationMs,
          createdAt: now,
        },
      },
      { status: 201 }
    );
  }

  return methodNotAllowed("GET, POST");
}
