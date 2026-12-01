import { getDb } from "../_shared/_db.js";

export async function onRequest({ request: req, env }) {
  const db = getDb(env);

  if (req.method === "GET") {
    const url = new URL(req.url);
    const roomId = url.searchParams.get("roomId");
    const sessionId = url.searchParams.get("sessionId");
    if (!roomId || roomId.length > 100 || !sessionId || sessionId.length > 80) {
      return Response.json({ error: "roomId and sessionId are required." }, { status: 400 });
    }

    const result = await db.execute({
      sql: `SELECT jr.status, r.status AS room_status, r.name, r.code,
                   r.host_session_id,
                   (SELECT COUNT(*) FROM room_members
                    WHERE room_id = r.id AND left_at IS NULL) AS participant_count
            FROM room_join_requests jr
            JOIN rooms r ON r.id = jr.room_id
            WHERE jr.room_id = ? AND jr.session_id = ?`,
      args: [roomId, sessionId],
    });
    const request = result.rows[0];
    if (!request) return Response.json({ error: "Join request not found." }, { status: 404 });
    if (request.room_status !== "active") {
      return Response.json({ status: "closed" });
    }

    return Response.json({
      status: request.status,
      roomId,
      name: request.name,
      code: request.code,
      hostSessionId: request.host_session_id,
      participantCount: Number(request.participant_count),
    });
  }

  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const roomId = typeof body.roomId === "string" ? body.roomId : "";
  const requesterSessionId =
    typeof body.requesterSessionId === "string" ? body.requesterSessionId : "";
  const decision = typeof body.decision === "string" ? body.decision : "";
  if (
    !roomId ||
    roomId.length > 100 ||
    !requesterSessionId ||
    requesterSessionId.length > 80 ||
    !["approve", "reject", "cancel"].includes(decision)
  ) {
    return Response.json({ error: "Invalid join request action." }, { status: 400 });
  }

  if (decision === "cancel") {
    const result = await db.execute({
      sql: `UPDATE room_join_requests SET status = 'cancelled', decided_at = ?
            WHERE room_id = ? AND session_id = ? AND status = 'pending'`,
      args: [Date.now(), roomId, requesterSessionId],
    });
    if (result.rowsAffected === 0) {
      const current = await db.execute({
        sql: `SELECT jr.status, r.status AS room_status, r.name, r.code,
                     r.host_session_id,
                     (SELECT COUNT(*) FROM room_members
                      WHERE room_id = r.id AND left_at IS NULL) AS participant_count
              FROM room_join_requests jr
              JOIN rooms r ON r.id = jr.room_id
              WHERE jr.room_id = ? AND jr.session_id = ?`,
        args: [roomId, requesterSessionId],
      });
      const request = current.rows[0];
      if (request?.status === "approved" && request.room_status === "active") {
        return Response.json({
          status: "approved",
          roomId,
          name: request.name,
          code: request.code,
          hostSessionId: request.host_session_id,
          participantCount: Number(request.participant_count),
        });
      }
      if (request?.room_status !== "active") {
        return Response.json({ status: "closed" });
      }
    }
    return Response.json({ status: result.rowsAffected > 0 ? "cancelled" : "unchanged" });
  }

  const hostSessionId =
    typeof body.hostSessionId === "string" ? body.hostSessionId : "";
  if (!hostSessionId || hostSessionId.length > 80) {
    return Response.json({ error: "A valid host session is required." }, { status: 400 });
  }

  if (decision === "reject") {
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
      args: [Date.now(), roomId, requesterSessionId, hostSessionId, hostSessionId],
    });
    if (result.rowsAffected === 0) {
      return Response.json(
        { error: "This request is no longer pending or you are not the room host." },
        { status: 409 }
      );
    }
    return Response.json({ status: "rejected" });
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
          args: [now, now, hostSessionId, roomId, requesterSessionId, hostSessionId],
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
          args: [now, roomId, requesterSessionId, hostSessionId, hostSessionId],
        },
      ],
      "write"
    );
    if (results[0].rows.length === 0) {
      return Response.json(
        { error: "This request is no longer pending or you are not the room host." },
        { status: 409 }
      );
    }
  } catch (error) {
    if (String(error.message).includes("group room is full")) {
      return Response.json(
        { error: "This room is full (maximum 10 people)." },
        { status: 409 }
      );
    }
    throw error;
  }

  return Response.json({ status: "approved" });
};
