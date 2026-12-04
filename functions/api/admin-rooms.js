import { getDb } from "../_shared/_db.js";
import { hasAdminSession } from "../_shared/_admin.js";
import { HEARTBEAT_TIMEOUT_MS, cleanupInactiveData } from "../_shared/_presence.js";
import { createRoomCode } from "../_shared/_rooms.js";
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
  const limited = rateLimit(req, "admin-rooms", 60, 60_000);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);

  if (!hasAdminSession(req, env)) {
    return json({ error: "Admin authentication required." }, { status: 401 });
  }

  const db = getDb(env);

  if (req.method === "GET") {
    const now = Date.now();
    await cleanupInactiveData(db, now);
    const result = await db.execute({
      sql: `SELECT r.id, r.room_type, r.name, r.code, r.created_at, r.locked,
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
          locked: Number(row.locked) === 1,
          createdAt: row.created_at,
          participants: [],
        });
      }

      if (row.session_id) {
        roomsById.get(row.id).participants.push({
          sessionId: String(row.session_id),
          id: String(row.session_id).slice(0, 8),
          joinedAt: row.joined_at,
          lastSeen: row.last_seen,
          online: Number(row.last_seen) >= now - HEARTBEAT_TIMEOUT_MS,
        });
      }
    }

    for (const room of roomsById.values()) {
      if (room.type === "random") {
        const row = result.rows.find((candidate) => candidate.id === room.id);
        const knownIds = new Set(room.participants.map((participant) => participant.sessionId));
        for (const sessionId of [row.user_a, row.user_b]) {
          if (sessionId && !knownIds.has(String(sessionId))) {
            room.participants.push({
              sessionId: String(sessionId),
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
      online: Number(row.created_at) >= now - HEARTBEAT_TIMEOUT_MS,
    }));

    return json({ rooms: Array.from(roomsById.values()), waitingUsers });
  }

  if (req.method === "POST") {
    const originError = rejectCrossOrigin(req);
    if (originError) return originError;
    const contentTypeError = requireJson(req);
    if (contentTypeError) return contentTypeError;
    const bodySizeError = requireBodySize(req);
    if (bodySizeError) return bodySizeError;

    const writeLimited = rateLimit(req, "admin-rooms-write", 20, 60_000);
    if (!writeLimited.ok) return tooManyRequests(writeLimited.retryAfter);

    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Invalid JSON body." }, { status: 400 });
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length < 2 || name.length > 60) {
      return json({ error: "Room name must be between 2 and 60 characters." }, {
        status: 400,
      });
    }

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = createRoomCode();
      const id = crypto.randomUUID();
      try {
        await db.execute({
          sql: `INSERT INTO rooms (id, user_a, user_b, status, created_at, room_type, name, code)
                VALUES (?, '', '', 'active', ?, 'group', ?, ?)`,
          args: [id, Date.now(), name, code],
        });
        return json({ room: { id, name, code, type: "group" } }, { status: 201 });
      } catch (error) {
        if (String(error.message).includes("rooms.code")) continue;
        throw error;
      }
    }

    return json({ error: "Could not generate a unique room code." }, { status: 503 });
  }

  return methodNotAllowed("GET, POST");
}
