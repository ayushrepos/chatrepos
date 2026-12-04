import { getDb } from "../_shared/_db.js";
import { HEARTBEAT_TIMEOUT_MS } from "../_shared/_presence.js";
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

const VISITOR_ONLINE_WINDOW_MS = 45_000;

export async function onRequest({ request: req, env }) {
  if (req.method !== "POST") return methodNotAllowed("POST");

  const originError = rejectCrossOrigin(req);
  if (originError) return originError;
  const contentTypeError = requireJson(req);
  if (contentTypeError) return contentTypeError;
  const bodySizeError = requireBodySize(req, 2048);
  if (bodySizeError) return bodySizeError;

  const session = readSession(req, env);
  if (!session) {
    return json({ error: "A secure session is required. Reload the page." }, { status: 401 });
  }
  const sessionId = session.sessionId;

  const limited = rateLimit(req, "activity", 120, 60_000, sessionId);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);

  const db = getDb(env);
  const now = Date.now();

  let presenceReady = true;
  try {
    await db.batch(
      [
        {
          sql: `INSERT INTO site_presence (session_id, created_at, last_seen)
                VALUES (?, ?, ?)
                ON CONFLICT(session_id)
                DO UPDATE SET last_seen = excluded.last_seen`,
          args: [sessionId, now, now],
        },
        {
          sql: "DELETE FROM site_presence WHERE last_seen <= ?",
          args: [now - VISITOR_ONLINE_WINDOW_MS],
        },
      ],
      "write"
    );
  } catch (error) {
    if (!String(error.message).toLowerCase().includes("no such table")) throw error;
    presenceReady = false;
  }

  const counts = await db.execute({
    sql: `SELECT
            (SELECT COUNT(*) FROM site_presence
             WHERE last_seen >= ?) AS online_visitors,
            (SELECT COUNT(DISTINCT session_id) FROM room_members
             WHERE left_at IS NULL AND last_seen >= ?) AS active_chatters,
            (SELECT COUNT(*) FROM waiting_users
             WHERE created_at >= ?) AS waiting_users,
            (SELECT COUNT(*) FROM rooms
             WHERE status = 'active') AS active_rooms`,
    args: [
      now - VISITOR_ONLINE_WINDOW_MS,
      now - HEARTBEAT_TIMEOUT_MS,
      now - HEARTBEAT_TIMEOUT_MS,
    ],
  });
  const row = counts.rows[0] || {};
  const activeChatters = Number(row.active_chatters) || 0;
  const waitingUsers = Number(row.waiting_users) || 0;

  return json({
    onlineVisitors: presenceReady
      ? Number(row.online_visitors) || 0
      : activeChatters + waitingUsers,
    activeChatters,
    waitingUsers,
    activeRooms: Number(row.active_rooms) || 0,
    presenceReady,
    updatedAt: now,
  });
}
