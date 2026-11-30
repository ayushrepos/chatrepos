import { randomInt, randomUUID } from "node:crypto";
import { getDb } from "./_db.js";
import { hasAdminSession } from "./_admin.js";

const ROOM_CODE_CHARACTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function createRoomCode() {
  return Array.from(
    { length: 6 },
    () => ROOM_CODE_CHARACTERS[randomInt(ROOM_CODE_CHARACTERS.length)]
  ).join("");
}

export default async (req) => {
  if (!hasAdminSession(req)) {
    return Response.json({ error: "Admin authentication required." }, { status: 401 });
  }

  const db = getDb();

  if (req.method === "GET") {
    const now = Date.now();
    const result = await db.execute({
      sql: `SELECT r.id, r.room_type, r.name, r.code, r.created_at,
                   r.user_a, r.user_b, m.session_id, m.joined_at, m.last_seen
            FROM rooms r
            LEFT JOIN room_members m
              ON m.room_id = r.id AND m.left_at IS NULL
            WHERE r.status = 'active'
            ORDER BY r.created_at DESC, m.joined_at ASC`,
    });

    const roomsById = new Map();
    for (const row of result.rows) {
      if (!roomsById.has(row.id)) {
        roomsById.set(row.id, {
          id: row.id,
          type: row.room_type,
          name: row.name || "Random chat",
          code: row.code,
          createdAt: row.created_at,
          participants: [],
        });
      }

      if (row.session_id) {
        roomsById.get(row.id).participants.push({
          id: String(row.session_id).slice(0, 8),
          joinedAt: row.joined_at,
          lastSeen: row.last_seen,
          online: Number(row.last_seen) >= now - 45_000,
        });
      }
    }

    for (const room of roomsById.values()) {
      if (room.type === "random") {
        const row = result.rows.find((candidate) => candidate.id === room.id);
        const knownIds = new Set(room.participants.map((participant) => participant.id));
        for (const sessionId of [row.user_a, row.user_b]) {
          if (sessionId && !knownIds.has(String(sessionId).slice(0, 8))) {
            room.participants.push({
              id: String(sessionId).slice(0, 8),
              joinedAt: room.createdAt,
              lastSeen: null,
              online: false,
            });
          }
        }
      }
      room.onlineCount = room.participants.filter((participant) => participant.online).length;
      room.participantCount = room.participants.length;
    }

    const waitingResult = await db.execute({
      sql: "SELECT session_id, created_at FROM waiting_users ORDER BY created_at ASC",
    });
    const waitingUsers = waitingResult.rows.map((row) => ({
      id: String(row.session_id).slice(0, 8),
      createdAt: row.created_at,
      online: Number(row.created_at) >= now - 45_000,
    }));

    return Response.json(
      { rooms: Array.from(roomsById.values()), waitingUsers },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  if (req.method === "POST") {
    let body;
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length < 2 || name.length > 60) {
      return Response.json({ error: "Room name must be between 2 and 60 characters." }, {
        status: 400,
      });
    }

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = createRoomCode();
      const id = randomUUID();
      try {
        await db.execute({
          sql: `INSERT INTO rooms (id, user_a, user_b, status, created_at, room_type, name, code)
                VALUES (?, '', '', 'active', ?, 'group', ?, ?)`,
          args: [id, Date.now(), name, code],
        });
        return Response.json({ room: { id, name, code, type: "group" } }, { status: 201 });
      } catch (error) {
        if (String(error.message).includes("rooms.code")) continue;
        throw error;
      }
    }

    return Response.json({ error: "Could not generate a unique room code." }, { status: 503 });
  }

  return new Response("Method Not Allowed", { status: 405 });
};
