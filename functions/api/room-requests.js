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

export async function onRequest({ request: req, env }) {
  const session = readSession(req, env);
  if (!session) {
    return json({ error: "A secure session is required. Reload the page." }, { status: 401 });
  }
  const sessionId = session.sessionId;
  const db = getDb(env);

  if (req.method === "GET") {
    const limited = rateLimit(req, "room-requests-read", 60, 60_000, sessionId);
    if (!limited.ok) return tooManyRequests(limited.retryAfter);
    const limitedByIp = rateLimit(req, "room-requests-read-ip", 120, 60_000);
    if (!limitedByIp.ok) return tooManyRequests(limitedByIp.retryAfter);

    const url = new URL(req.url);
    const roomId = url.searchParams.get("roomId") || "";
    if (!roomId || roomId.length > 100) {
      return json({ error: "roomId is required." }, { status: 400 });
    }

    // Keep waiting requests alive without writing on every single poll.
    const seenAt = Date.now();
    await db.execute({
      sql: `UPDATE room_join_requests SET last_seen = ?
            WHERE room_id = ? AND session_id = ? AND status = 'pending'
              AND COALESCE(last_seen, 0) <= ?`,
      args: [seenAt, roomId, sessionId, seenAt - 4_000],
    });

    const result = await db.execute({
      sql: `SELECT jr.status, r.status AS room_status, r.name, r.code,
                   r.host_session_id, r.locked, r.video_enabled,
                   (SELECT COUNT(*) FROM room_members
                    WHERE room_id = r.id AND left_at IS NULL) AS participant_count
            FROM room_join_requests jr
            JOIN rooms r ON r.id = jr.room_id
            WHERE jr.room_id = ? AND jr.session_id = ?`,
      args: [roomId, sessionId],
    });
    const request = result.rows[0];
    if (!request) return json({ error: "Join request not found." }, { status: 404 });
    if (request.room_status !== "active") {
      return json({ status: "closed" });
    }

    return json({
      status: request.status,
      roomId,
      name: request.name,
      code: request.code,
      isHost: request.host_session_id === sessionId,
      locked: Number(request.locked) === 1,
      videoEnabled: Number(request.video_enabled) === 1,
      participantCount: Number(request.participant_count),
    });
  }

  if (req.method !== "POST") return methodNotAllowed("GET, POST");

  const originError = rejectCrossOrigin(req);
  if (originError) return originError;
  const contentTypeError = requireJson(req);
  if (contentTypeError) return contentTypeError;
  const bodySizeError = requireBodySize(req);
  if (bodySizeError) return bodySizeError;

  const limited = rateLimit(req, "room-requests-write", 30, 60_000, sessionId);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);
  const limitedByIp = rateLimit(req, "room-requests-write-ip", 60, 60_000);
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
  const requesterSessionId =
    typeof body.requesterSessionId === "string" ? body.requesterSessionId : "";
  const decision = typeof body.decision === "string" ? body.decision : "";
  if (
    !roomId ||
    roomId.length > 100 ||
    !["approve", "reject", "cancel"].includes(decision)
  ) {
    return json({ error: "Invalid join request action." }, { status: 400 });
  }

  if (decision === "cancel") {
    const result = await db.execute({
      sql: `UPDATE room_join_requests SET status = 'cancelled', decided_at = ?
            WHERE room_id = ? AND session_id = ? AND status = 'pending'`,
      args: [Date.now(), roomId, sessionId],
    });
    if (result.rowsAffected === 0) {
      const current = await db.execute({
        sql: `SELECT jr.status, r.status AS room_status, r.name, r.code,
                     r.host_session_id, r.video_enabled,
                     (SELECT COUNT(*) FROM room_members
                      WHERE room_id = r.id AND left_at IS NULL) AS participant_count
              FROM room_join_requests jr
              JOIN rooms r ON r.id = jr.room_id
              WHERE jr.room_id = ? AND jr.session_id = ?`,
        args: [roomId, sessionId],
      });
      const request = current.rows[0];
      if (request?.status === "approved" && request.room_status === "active") {
        return json({
          status: "approved",
          roomId,
          name: request.name,
          code: request.code,
          isHost: request.host_session_id === sessionId,
          videoEnabled: Number(request.video_enabled) === 1,
          participantCount: Number(request.participant_count),
        });
      }
      if (request?.room_status !== "active") {
        return json({ status: "closed" });
      }
    }
    return json({ status: result.rowsAffected > 0 ? "cancelled" : "unchanged" });
  }

  if (!requesterSessionId || requesterSessionId.length > 80) {
    return json({ error: "A valid requester session is required." }, { status: 400 });
  }

  if (decision === "reject") {
    // The host is the authenticated caller. Never trust a hostSessionId from the body.
    const result = await db.execute({
      sql: `UPDATE room_join_requests
            SET status = 'rejected', decided_at = ?
            WHERE room_id = ? AND session_id = ? AND status = 'pending'
              AND EXISTS (
                SELECT 1 FROM rooms r
                JOIN room_members m ON m.room_id = r.id AND m.session_id = ?
                WHERE r.id = room_join_requests.room_id
                  AND r.status = 'active' AND r.host_session_id = ?
                  AND m.left_at IS NULL
              )`,
      args: [Date.now(), roomId, requesterSessionId, sessionId, sessionId],
    });
    if (result.rowsAffected === 0) {
      return json(
        { error: "This request is no longer pending or you are not the room host." },
        { status: 409 }
      );
    }
    return json({ status: "rejected" });
  }

  const now = Date.now();
  try {
    const results = await db.batch(
      [
        {
          sql: `INSERT INTO room_members (room_id, session_id, joined_at, last_seen, left_at)
                SELECT r.id, jr.session_id, ?, ?, NULL
                FROM room_join_requests jr
                JOIN rooms r ON r.id = jr.room_id
                JOIN room_members host
                  ON host.room_id = r.id AND host.session_id = ? AND host.left_at IS NULL
                WHERE jr.room_id = ? AND jr.session_id = ? AND jr.status = 'pending'
                  AND r.status = 'active' AND r.host_session_id = ?
                ON CONFLICT(room_id, session_id)
                DO UPDATE SET joined_at = excluded.joined_at,
                              last_seen = excluded.last_seen,
                              disconnect_requested_at = NULL,
                              left_at = NULL
                RETURNING session_id`,
          args: [now, now, sessionId, roomId, requesterSessionId, sessionId],
        },
        {
          sql: `UPDATE room_join_requests
                SET status = 'approved', decided_at = ?
                WHERE room_id = ? AND session_id = ? AND status = 'pending'
                  AND EXISTS (
                    SELECT 1 FROM rooms r
                    JOIN room_members host
                      ON host.room_id = r.id AND host.session_id = ? AND host.left_at IS NULL
                    JOIN room_members entrant
                      ON entrant.room_id = r.id
                      AND entrant.session_id = room_join_requests.session_id
                      AND entrant.left_at IS NULL
                    WHERE r.id = room_join_requests.room_id
                      AND r.status = 'active' AND r.host_session_id = ?
                  )`,
          args: [now, roomId, requesterSessionId, sessionId, sessionId],
        },
      ],
      "write"
    );
    if (results[0].rows.length === 0) {
      return json(
        { error: "This request is no longer pending or you are not the room host." },
        { status: 409 }
      );
    }
  } catch (error) {
    if (String(error.message).includes("group room is full")) {
      return json({ error: "This room is full (maximum 10 people)." }, { status: 409 });
    }
    throw error;
  }

  return json({ status: "approved" });
}
