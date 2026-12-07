import { getDb } from "../_shared/_db.js";
import { readSession } from "../_shared/_session.js";
import { kickGroupParticipant, setGroupRoomLock } from "../_shared/_room-management.js";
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

  const limited = rateLimit(req, "room-manage", 20, 60_000, sessionId);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);
  const limitedByIp = rateLimit(req, "room-manage-ip", 40, 60_000);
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
  const participantSessionId =
    typeof body.participantSessionId === "string" ? body.participantSessionId : "";
  const action = typeof body.action === "string" ? body.action : "";
  if (
    !roomId ||
    roomId.length > 100 ||
    !["lock", "unlock", "kick"].includes(action) ||
    (action === "kick" &&
      (!participantSessionId ||
        participantSessionId.length > 80 ||
        participantSessionId === sessionId))
  ) {
    return json({ error: "Invalid room management action." }, { status: 400 });
  }

  const db = getDb(env);
  const now = Date.now();

  if (action === "lock" || action === "unlock") {
    const updated = await setGroupRoomLock(db, roomId, action === "lock", now, sessionId);
    if (!updated) {
      return json({ error: "Only the host or a co-host can manage this room." }, {
        status: 403,
      });
    }
    return json({ status: action === "lock" ? "locked" : "unlocked" });
  }

  const kicked = await kickGroupParticipant(
    db,
    roomId,
    participantSessionId,
    now,
    sessionId
  );
  if (!kicked) {
    return json(
      { error: "Participant not found, or you don't have permission to remove them." },
      { status: 403 }
    );
  }
  return json({ status: "kicked" });
}
