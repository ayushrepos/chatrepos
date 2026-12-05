import { getDb } from "../_shared/_db.js";
import {
  HEARTBEAT_TIMEOUT_MS,
  VISITOR_ONLINE_WINDOW_MS,
  expireIdleMeetings,
} from "../_shared/_presence.js";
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

const CLIENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  let payload;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const clientId = typeof payload.clientId === "string" ? payload.clientId : "";
  if (!CLIENT_ID_PATTERN.test(clientId)) {
    return json({ error: "A valid clientId is required." }, { status: 400 });
  }
  if (payload.leaving !== undefined && typeof payload.leaving !== "boolean") {
    return json({ error: "Invalid presence action." }, { status: 400 });
  }

  const db = getDb(env);
  const now = Date.now();

  let presenceReady = true;
  try {
    const presenceStatements = payload.leaving
      ? [
          {
            sql: "DELETE FROM site_presence_tabs WHERE client_id = ? AND session_id = ?",
            args: [clientId, sessionId],
          },
        ]
      : [
        {
          sql: `INSERT INTO site_presence_tabs (client_id, session_id, created_at, last_seen)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(client_id)
                DO UPDATE SET session_id = excluded.session_id, last_seen = excluded.last_seen`,
          args: [clientId, sessionId, now, now],
        },
      ];
    presenceStatements.push(
      {
        sql: "DELETE FROM site_presence_tabs WHERE last_seen <= ?",
        args: [now - VISITOR_ONLINE_WINDOW_MS],
      }
    );
    await db.batch(
      presenceStatements,
      "write"
    );
  } catch (error) {
    if (!String(error.message).toLowerCase().includes("no such table")) throw error;
    presenceReady = false;
  }

  // Ends meetings that have been silent for an hour and wipes their data. The
  // sweep throttles itself, and a failure here must never break presence.
  try {
    await expireIdleMeetings(db, now);
  } catch {
    // Ignore: the next heartbeat or admin cleanup runs it again.
  }

  const counts = await db.execute({
    sql: `SELECT
            (SELECT COUNT(DISTINCT session_id) FROM site_presence_tabs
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
