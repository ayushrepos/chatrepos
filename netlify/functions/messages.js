import { getDb } from "./_db.js";

export default async (req) => {
  const db = getDb();

  if (req.method === "GET") {
    const url = new URL(req.url);
    const roomId = url.searchParams.get("roomId");
    const afterId = Number(url.searchParams.get("afterId") || "0");

    if (!roomId) {
      return Response.json({ error: "roomId required" }, { status: 400 });
    }

    const roomRes = await db.execute({
      sql: "SELECT status, closed_by FROM rooms WHERE id = ?",
      args: [roomId],
    });

    if (roomRes.rows.length === 0) {
      return Response.json({ error: "Room not found" }, { status: 404 });
    }

    const msgsRes = await db.execute({
      sql: `SELECT id, sender_id, body, created_at FROM messages
            WHERE room_id = ? AND id > ?
            ORDER BY id ASC`,
      args: [roomId, Number.isFinite(afterId) ? afterId : 0],
    });

    return Response.json({
      roomStatus: roomRes.rows[0].status,
      closedBy: roomRes.rows[0].closed_by,
      messages: msgsRes.rows,
    });
  }

  if (req.method === "POST") {
    const { roomId, senderId, body } = await req.json();
    const cleanText = typeof body === "string" ? body.trim() : "";

    if (!roomId || !senderId || !cleanText || cleanText.length > 1000) {
      return Response.json({ error: "Invalid message" }, { status: 400 });
    }

    const roomRes = await db.execute({
      sql: "SELECT status, user_a, user_b FROM rooms WHERE id = ?",
      args: [roomId],
    });

    if (roomRes.rows.length === 0) {
      return Response.json({ error: "Room not found" }, { status: 404 });
    }

    const room = roomRes.rows[0];
    if (room.status !== "active") {
      return Response.json({ error: "Room closed" }, { status: 409 });
    }
    if (senderId !== room.user_a && senderId !== room.user_b) {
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