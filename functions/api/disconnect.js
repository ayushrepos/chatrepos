import { getDb } from "../_shared/_db.js";
import { DISCONNECT_GRACE_MS, finalizeInactiveMembers } from "../_shared/_presence.js";
import { readSession } from "../_shared/_session.js";
import {
  empty,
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

  const limited = rateLimit(req, "disconnect", 20, 60_000, sessionId);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);
  const limitedByIp = rateLimit(req, "disconnect-ip", 30, 60_000);
  if (!limitedByIp.ok) return tooManyRequests(limitedByIp.retryAfter);

  let payload;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const { roomId, clientId } = payload;
  if (
    typeof roomId !== "string" ||
    !roomId ||
    typeof clientId !== "string" ||
    !clientId ||
    roomId.length > 100 ||
    clientId.length > 80
  ) {
    return json({ error: "roomId and clientId are required." }, { status: 400 });
  }

  const db = getDb(env);
  const now = Date.now();
  await db.execute({
    sql: `UPDATE room_members SET disconnect_requested_at = ?
          WHERE room_id = ? AND session_id = ? AND client_id = ?
            AND left_at IS NULL
            AND EXISTS (
              SELECT 1 FROM rooms WHERE id = ? AND status = 'active'
            )`,
    args: [now, roomId, sessionId, clientId, roomId],
  });

  await new Promise((resolve) => setTimeout(resolve, DISCONNECT_GRACE_MS));
  await finalizeInactiveMembers(db, roomId, Date.now());

  return empty(204);
}
