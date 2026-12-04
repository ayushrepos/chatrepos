import { getDb } from "../_shared/_db.js";
import {
  json,
  methodNotAllowed,
  rateLimit,
  tooManyRequests,
} from "../_shared/_security.js";

export async function onRequest({ request, env }) {
  if (request.method !== "GET") return methodNotAllowed("GET");

  const limited = rateLimit(request, "health", 20, 60_000);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);

  if (!env?.TURSO_DATABASE_URL || !env?.TURSO_AUTH_TOKEN) {
    return json(
      { status: "error", code: "database_binding_missing" },
      { status: 503 }
    );
  }

  let db;
  try {
    db = getDb(env);
    await db.execute("SELECT 1");
  } catch (error) {
    console.error("Database health check could not connect to Turso.", error);
    return json(
      { status: "error", code: "database_unavailable" },
      { status: 503 }
    );
  }

  try {
    await db.batch(
      [
        "SELECT id, user_a, user_b, status, room_type, code, host_session_id, locked FROM rooms LIMIT 0",
        `SELECT room_id, session_id, joined_at, last_seen, left_at, client_id,
                disconnect_requested_at FROM room_members LIMIT 0`,
        "SELECT room_id, session_id, status, created_at, decided_at, last_seen FROM room_join_requests LIMIT 0",
        "SELECT session_id, created_at FROM waiting_users LIMIT 0",
        "SELECT id, room_id, sender_id, body, created_at, kind, media_id FROM messages LIMIT 0",
        "SELECT message_id, room_id, session_id, emoji, created_at FROM message_reactions LIMIT 0",
        "SELECT id, room_id, kind, mime_type, byte_size, duration_ms, created_at FROM message_media LIMIT 0",
        "SELECT session_id, created_at, last_seen FROM site_presence LIMIT 0",
        "SELECT id, room_id, event_type, actor_type, actor_session_id, subject_session_id, created_at FROM room_events LIMIT 0",
        "SELECT bucket_kind, bucket_start, metric, value FROM usage_metrics LIMIT 0",
        "SELECT client_id, session_id, created_at, last_seen FROM site_presence_tabs LIMIT 0",
      ].map((sql) => ({ sql, args: [] })),
      "read"
    );
  } catch (error) {
    console.error("Database health check found an incomplete schema.", error);
    return json(
      { status: "error", code: "database_schema_incomplete" },
      { status: 503 }
    );
  }

  return json({ status: "ok", database: "connected", schema: "ready" });
}
