import { getDb } from "./_db.js";

export default async (req) => {
  const db = getDb();

  if (req.method === "GET") {
    const url = new URL(req.url);
    const roomId = url.searchParams.get("roomId");
    const sessionId = url.searchParams.get("sessionId");
    const afterId = Number(url.searchParams.get("afterId") || "0");

    if (!roomId || !sessionId) {
      return Response.json({ error: "roomId and sessionId required" }, { status: 400 });
    }

    const roomRes = await db.execute({
      sql: "SELECT status, closed_by, room_type, name, user_a, user_b FROM rooms WHERE id = ?",
      args: [roomId],
    });

    if (roomRes.rows.length === 0) {
      return Response.json({ error: "Room not found" }, { status: 404 });
    }

    const room = roomRes.rows[0];
    if (room.room_type === "group") {
      const membership = await db.execute({
        sql: `UPDATE room_members SET last_seen = ?
              WHERE room_id = ? AND session_id = ? AND left_at IS NULL
              RETURNING session_id`,
        args: [Date.now(), roomId, sessionId],
      });
      if (membership.rows.length === 0) {
        return Response.json({ error: "Forbidden" }, { status: 403 });
      }
    } else if (sessionId !== room.user_a && sessionId !== room.user_b) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    } else if (room.status === "active") {
      const now = Date.now();
      await db.execute({
        sql: `INSERT INTO room_members (room_id, session_id, joined_at, last_seen, left_at)
              VALUES (?, ?, ?, ?, NULL)
              ON CONFLICT(room_id, session_id)
              DO UPDATE SET last_seen = excluded.last_seen, left_at = NULL`,
        args: [roomId, sessionId, now, now],
      });
    }

    let participantCount = null;
    if (room.room_type === "group") {
      const count = await db.execute({
        sql: `SELECT COUNT(*) AS count FROM room_members
              WHERE room_id = ? AND left_at IS NULL`,
        args: [roomId],
      });
      participantCount = Number(count.rows[0].count);
    }

    const msgsRes = await db.execute({
      sql: `SELECT id, sender_id, body, created_at FROM messages
            WHERE room_id = ? AND id > ?
            ORDER BY id ASC`,
      args: [roomId, Number.isFinite(afterId) ? afterId : 0],
    });

    return Response.json({
      roomStatus: room.status,
      closedBy: room.closed_by,
      roomType: room.room_type,
      roomName: room.name,
      participantCount,
      messages: msgsRes.rows,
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
      senderId.length > 80 ||
      !cleanText ||
      cleanText.length > 1000
    ) {
      return Response.json({ error: "Invalid message" }, { status: 400 });
    }

    const roomRes = await db.execute({
      sql: "SELECT status, room_type, user_a, user_b FROM rooms WHERE id = ?",
      args: [roomId],
    });

    if (roomRes.rows.length === 0) {
      return Response.json({ error: "Room not found" }, { status: 404 });
    }

    const room = roomRes.rows[0];
    if (room.status !== "active") {
      return Response.json({ error: "Room closed" }, { status: 409 });
    }
    if (room.room_type === "group") {
      const membership = await db.execute({
        sql: `UPDATE room_members SET last_seen = ?
              WHERE room_id = ? AND session_id = ? AND left_at IS NULL
              RETURNING session_id`,
        args: [Date.now(), roomId, senderId],
      });
      if (membership.rows.length === 0) {
        return Response.json({ error: "Forbidden" }, { status: 403 });
      }
    } else if (senderId !== room.user_a && senderId !== room.user_b) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }

    const inserted = await db.execute({
      sql: `INSERT INTO messages (room_id, sender_id, body, created_at)
            VALUES (?, ?, ?, ?)
            RETURNING id, sender_id, body, created_at`,
      args: [roomId, senderId, cleanText, Date.now()],
    });

    return Response.json({ message: inserted.rows[0] }, { status: 201 });
  }

  return new Response("Method Not Allowed", { status: 405 });
};