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

  const limited = rateLimit(req, "match", 90, 60_000, sessionId);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);
  const limitedByIp = rateLimit(req, "match-ip", 150, 60_000);
  if (!limitedByIp.ok) return tooManyRequests(limitedByIp.retryAfter);

  const db = getDb(env);
  const now = Date.now();

  await db.execute({
    sql: "DELETE FROM waiting_users WHERE created_at < ?",
    args: [now - HEARTBEAT_TIMEOUT_MS],
  });

  const existing = await db.execute({
    sql: `SELECT id, user_a, user_b FROM rooms
          WHERE status = 'active' AND room_type = 'random'
            AND (user_a = ? OR user_b = ?)
          LIMIT 1`,
    args: [sessionId, sessionId],
  });

  if (existing.rows.length > 0) {
    return json({ status: "matched", roomId: existing.rows[0].id });
  }

  const candidate = await db.execute({
    sql: `SELECT session_id FROM waiting_users
          WHERE session_id != ?
          ORDER BY created_at ASC LIMIT 1`,
    args: [sessionId],
  });

  if (candidate.rows.length > 0) {
    const partnerId = candidate.rows[0].session_id;

    // Claim the partner atomically so two callers cannot match the same waiting user.
    const claimed = await db.execute({
      sql: `DELETE FROM waiting_users
            WHERE session_id = ?
            RETURNING session_id`,
      args: [partnerId],
    });

    if (claimed.rows.length > 0) {
      const roomId = crypto.randomUUID();
      await db.batch(
        [
          {
            sql: "DELETE FROM waiting_users WHERE session_id = ?",
            args: [sessionId],
          },
          {
            sql: `INSERT INTO rooms (
                    id, user_a, user_b, status, created_at, room_type
                  ) VALUES (?, ?, ?, 'active', ?, 'random')`,
            args: [roomId, partnerId, sessionId, now],
          },
        ],
        "write"
      );

      // Never return partnerId: a session ID must not act as a credential.
      return json({ status: "matched", roomId });
    }
  }

  await db.execute({
    sql: `INSERT INTO waiting_users (session_id, created_at)
          VALUES (?, ?)
          ON CONFLICT(session_id) DO UPDATE SET
            created_at = excluded.created_at`,
    args: [sessionId, now],
  });

  return json({ status: "waiting" });
}
