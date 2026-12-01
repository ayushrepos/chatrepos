import { getDb } from "../_shared/_db.js";
import { finalizeInactiveMembers } from "../_shared/_presence.js";

export async function onRequest({ request: req, env }) {
  const db = getDb(env);

  if (req.method === "GET") {
    const url = new URL(req.url);
    const roomId = url.searchParams.get("roomId");
    const sessionId = url.searchParams.get("sessionId");
    const clientId = url.searchParams.get("clientId") || "";
    const afterId = Number(url.searchParams.get("afterId") || "0");

    if (!roomId || !sessionId || clientId.length > 80) {
      return Response.json({ error: "roomId, sessionId, and a valid clientId are required" }, {
        status: 400,
      });
    }

    const roomRes = await db.execute({
      sql: `SELECT status, closed_by, room_type, name, user_a, user_b, host_session_id
            FROM rooms WHERE id = ?`,
      args: [roomId],
    });

    if (roomRes.rows.length === 0) {
      return Response.json({ error: "Room not found" }, { status: 404 });
    }

    const room = roomRes.rows[0];
    if (room.status === "active" && room.room_type === "group") {
      const membership = await db.execute({
        sql: `UPDATE room_members
              SET last_seen = ?, client_id = CASE WHEN ? = '' THEN client_id ELSE ? END,
                  disconnect_requested_at = NULL
              WHERE room_id = ? AND session_id = ? AND left_at IS NULL
              RETURNING session_id`,
        args: [Date.now(), clientId, clientId, roomId, sessionId],
      });
      if (membership.rows.length === 0) {
        return Response.json({ error: "Forbidden" }, { status: 403 });
      }
    } else if (
      room.room_type === "random" &&
      sessionId !== room.user_a &&
      sessionId !== room.user_b
    ) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    } else if (room.status === "active") {
      const now = Date.now();
      await db.execute({
        sql: `INSERT INTO room_members (
                room_id, session_id, joined_at, last_seen, left_at, client_id,
                disconnect_requested_at
              )
              VALUES (?, ?, ?, ?, NULL, ?, NULL)
              ON CONFLICT(room_id, session_id)
              DO UPDATE SET last_seen = excluded.last_seen, left_at = NULL,
                            client_id = CASE WHEN excluded.client_id IS NULL
                              THEN room_members.client_id ELSE excluded.client_id END,
                            disconnect_requested_at = NULL`,
        args: [roomId, sessionId, now, now, clientId || null],
      });
    }

    if (room.status === "active" && url.searchParams.get("presenceCheck") === "1") {
      await finalizeInactiveMembers(db, roomId, Date.now());
    }

    const msgsRes = await db.execute({
      sql: `SELECT r.status AS room_status, r.closed_by, r.room_type, r.name,
                   r.host_session_id,
                   (SELECT COUNT(*) FROM room_members
                    WHERE room_id = r.id AND left_at IS NULL) AS participant_count,
                   m.id, m.sender_id, m.body, m.created_at
            FROM rooms r
            LEFT JOIN messages m ON m.room_id = r.id AND m.id > ?
            WHERE r.id = ?
            ORDER BY m.id ASC`,
      args: [Number.isFinite(afterId) ? afterId : 0, roomId],
    });
    const snapshot = msgsRes.rows[0];
    let joinRequests = [];
    if (
      snapshot.room_type === "group" &&
      snapshot.host_session_id === sessionId &&
      snapshot.room_status === "active" &&
      url.searchParams.get("includeRequests") === "1"
    ) {
      const requestResult = await db.execute({
        sql: `SELECT session_id, created_at FROM room_join_requests
              WHERE room_id = ? AND status = 'pending'
              ORDER BY created_at ASC`,
        args: [roomId],
      });
      joinRequests = requestResult.rows.map((request) => ({
        sessionId: request.session_id,
        createdAt: request.created_at,
      }));
    }

    return Response.json({
      roomStatus: snapshot.room_status,
      closedBy: snapshot.closed_by,
      roomType: snapshot.room_type,
      roomName: snapshot.name,
      hostSessionId: snapshot.host_session_id,
      participantCount:
        snapshot.room_type === "group" ? Number(snapshot.participant_count) : null,
      joinRequests,
      messages: msgsRes.rows
        .filter((message) => message.id !== null)
        .map(({ id, sender_id, body, created_at }) => ({ id, sender_id, body, created_at })),
    });
  }

  if (req.method === "POST") {
    let payload;
    try {
      payload = await req.json();
    } catch {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 });
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 });
    }
    const { roomId, senderId, body } = payload;
    const cleanText = typeof body === "string" ? body.trim() : "";

    if (
      typeof roomId !== "string" ||
      roomId.length > 100 ||
      typeof senderId !== "string" ||
      !senderId ||
      senderId.length > 80 ||
      !cleanText ||
      cleanText.length > 1000
    ) {
      return Response.json({ error: "Invalid message" }, { status: 400 });
    }

    const now = Date.now();
    const results = await db.batch(
      [
        {
          sql: `UPDATE room_members SET last_seen = ?, disconnect_requested_at = NULL
                WHERE room_id = ? AND session_id = ? AND left_at IS NULL
                  AND EXISTS (
                    SELECT 1 FROM rooms
                    WHERE id = ? AND room_type = 'group' AND status = 'active'
                  )`,
          args: [now, roomId, senderId, roomId],
        },
        {
          sql: `INSERT INTO messages (room_id, sender_id, body, created_at)
                SELECT ?, ?, ?, ?
                WHERE EXISTS (
                  SELECT 1 FROM rooms r
                  WHERE r.id = ? AND r.status = 'active'
                    AND (
                      (r.room_type = 'random' AND (r.user_a = ? OR r.user_b = ?))
                      OR (
                        r.room_type = 'group'
                        AND EXISTS (
                          SELECT 1 FROM room_members
                          WHERE room_id = r.id AND session_id = ? AND left_at IS NULL
                        )
                      )
                    )
                )
                RETURNING id, sender_id, body, created_at`,
          args: [roomId, senderId, cleanText, now, roomId, senderId, senderId, senderId],
        },
      ],
      "write"
    );
    const inserted = results[1].rows[0];
    if (inserted) {
      return Response.json({ message: inserted }, { status: 201 });
    }

    const roomRes = await db.execute({
      sql: "SELECT status FROM rooms WHERE id = ?",
      args: [roomId],
    });
    if (roomRes.rows.length === 0) {
      return Response.json({ error: "Room not found" }, { status: 404 });
    }
    if (roomRes.rows[0].status !== "active") {
      return Response.json({ error: "Room closed" }, { status: 409 });
    }
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  return new Response("Method Not Allowed", { status: 405 });
};