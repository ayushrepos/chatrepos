import { getDb } from "../_shared/_db.js";
import {
  HEARTBEAT_TIMEOUT_MS,
  finalizeInactiveMembers,
} from "../_shared/_presence.js";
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

const LAST_SEEN_WRITE_INTERVAL_MS = 4_000;
const MESSAGE_PAGE_SIZE = 500;

export async function onRequest({ request: req, env }) {
  const session = readSession(req, env);
  if (!session) {
    return json({ error: "A secure session is required. Reload the page." }, { status: 401 });
  }
  const sessionId = session.sessionId;
  const db = getDb(env);

  if (req.method === "GET") {
    const limited = rateLimit(req, "messages-read", 120, 60_000, sessionId);
    if (!limited.ok) return tooManyRequests(limited.retryAfter);

    const url = new URL(req.url);
    const roomId = url.searchParams.get("roomId") || "";
    const clientId = url.searchParams.get("clientId") || "";
    const afterIdRaw = Number(url.searchParams.get("afterId") || "0");
    const afterId = Number.isFinite(afterIdRaw) && afterIdRaw > 0 ? afterIdRaw : 0;
    const afterEventIdRaw = Number(url.searchParams.get("afterEventId") || "0");
    const afterEventId =
      Number.isFinite(afterEventIdRaw) && afterEventIdRaw > 0 ? afterEventIdRaw : 0;

    if (!roomId || roomId.length > 100 || clientId.length > 80) {
      return json({ error: "roomId and a valid clientId are required." }, { status: 400 });
    }

    const roomRes = await db.execute({
      sql: `SELECT status, closed_by, room_type, name, user_a, user_b, host_session_id, locked
            FROM rooms WHERE id = ?`,
      args: [roomId],
    });

    if (roomRes.rows.length === 0) {
      return json(
        { error: "This conversation has ended and its room data was deleted." },
        { status: 404 }
      );
    }

    const room = roomRes.rows[0];
    const isGroup = room.room_type === "group";
    const isParticipant =
      !isGroup && (sessionId === room.user_a || sessionId === room.user_b);
    let memberJoinedAt = 0;

    if (isGroup) {
      if (room.status === "active") {
        const membership = await db.execute({
          sql: `SELECT joined_at, last_seen, client_id, left_at FROM room_members
                WHERE room_id = ? AND session_id = ? LIMIT 1`,
          args: [roomId, sessionId],
        });
        const member = membership.rows[0];
        if (!member) {
          return json({ error: "Forbidden" }, { status: 403 });
        }
        if (member.left_at !== null) {
          const removal = await db.execute({
            sql: `SELECT actor_type FROM room_events
                  WHERE room_id = ? AND event_type = 'member_removed'
                    AND subject_session_id = ? AND created_at = ?
                  ORDER BY id DESC LIMIT 1`,
            args: [roomId, sessionId, member.left_at],
          });
          if (removal.rows.length > 0) {
            return json(
              {
                error:
                  removal.rows[0].actor_type === "admin"
                    ? "An admin removed you from this room."
                    : "The room host removed you from this room.",
                code: "member_removed",
              },
              { status: 403 }
            );
          }
          return json({ error: "Forbidden" }, { status: 403 });
        }
        memberJoinedAt = Number(member.joined_at) || 0;

        const now = Date.now();
        const lastSeen = Number(member.last_seen) || 0;
        if (
          now - lastSeen >= LAST_SEEN_WRITE_INTERVAL_MS ||
          (clientId && clientId !== member.client_id)
        ) {
          await db.execute({
            sql: `UPDATE room_members
                  SET last_seen = ?, client_id = ?, disconnect_requested_at = NULL
                  WHERE room_id = ? AND session_id = ? AND left_at IS NULL`,
            args: [now, clientId || member.client_id, roomId, sessionId],
          });
        }
      } else {
        const membership = await db.execute({
          sql: `SELECT joined_at FROM room_members
                WHERE room_id = ? AND session_id = ? LIMIT 1`,
          args: [roomId, sessionId],
        });
        if (membership.rows.length === 0) {
          return json({ error: "Forbidden" }, { status: 403 });
        }
        memberJoinedAt = Number(membership.rows[0].joined_at) || 0;
      }
    } else if (!isParticipant) {
      return json({ error: "Forbidden" }, { status: 403 });
    } else if (room.status === "active") {
      const now = Date.now();
      const membership = await db.execute({
        sql: `SELECT last_seen, left_at FROM room_members
              WHERE room_id = ? AND session_id = ? LIMIT 1`,
        args: [roomId, sessionId],
      });
      const member = membership.rows[0];

      if (!member) {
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
      } else if (now - (Number(member.last_seen) || 0) >= LAST_SEEN_WRITE_INTERVAL_MS) {
        await db.execute({
          sql: `UPDATE room_members
                SET last_seen = ?, left_at = NULL, disconnect_requested_at = NULL
                WHERE room_id = ? AND session_id = ?`,
          args: [now, roomId, sessionId],
        });
      }
    }

    if (room.status === "active" && url.searchParams.get("presenceCheck") === "1") {
      await finalizeInactiveMembers(db, roomId, Date.now());
    }

    const msgsRes = await db.execute({
      sql: `SELECT r.status AS room_status, r.closed_by, r.room_type, r.name,
                   r.host_session_id, r.locked, r.user_a, r.audio_locked, r.chat_locked,
                   (SELECT COUNT(*) FROM room_members
                    WHERE room_id = r.id AND left_at IS NULL) AS participant_count,
                   m.id, m.sender_id, m.body, m.created_at, m.kind AS message_kind,
                   m.media_id, mm.mime_type AS media_mime, mm.byte_size AS media_bytes,
                   mm.duration_ms AS media_duration
            FROM rooms r
            LEFT JOIN messages m ON m.room_id = r.id AND m.id > ?
            LEFT JOIN message_media mm ON mm.id = m.media_id
            WHERE r.id = ?
            ORDER BY m.id ASC
            LIMIT ?`,
      args: [afterId, roomId, MESSAGE_PAGE_SIZE],
    });
    const snapshot = msgsRes.rows[0];
    if (!snapshot) {
      return json(
        { error: "This conversation has ended and its room data was deleted." },
        { status: 404 }
      );
    }
    const isHost =
      snapshot.room_type === "group" && snapshot.host_session_id === sessionId;

    // Self flags are needed by every participant so host-enforced locks take effect.
    let myMicBlocked = false;
    let myCameraBlocked = false;
    let myCohost = false;
    let myChatBlocked = false;
    if (snapshot.room_type === "group") {
      const selfResult = await db.execute({
        sql: `SELECT mic_blocked, camera_blocked, is_cohost, chat_blocked FROM room_members
              WHERE room_id = ? AND session_id = ? AND left_at IS NULL LIMIT 1`,
        args: [roomId, sessionId],
      });
      const selfMember = selfResult.rows[0];
      myMicBlocked = Number(selfMember?.mic_blocked) === 1;
      myCameraBlocked = Number(selfMember?.camera_blocked) === 1;
      myCohost = Number(selfMember?.is_cohost) === 1;
      myChatBlocked = Number(selfMember?.chat_blocked) === 1;
    }

    const reactionsRes = await db.execute({
      sql: `SELECT message_id, session_id, emoji FROM message_reactions
            WHERE room_id = ?`,
      args: [roomId],
    });
    const reactions = reactionsRes.rows.map((reaction) => ({
      messageId: reaction.message_id,
      sessionId: reaction.session_id,
      emoji: reaction.emoji,
    }));

    // Clients need the current set of message IDs so they can drop messages
    // that another participant unsent between polls.
    const messageIdsRes = await db.execute({
      sql: `SELECT id FROM messages WHERE room_id = ? ORDER BY id ASC`,
      args: [roomId],
    });
    const messageIds = messageIdsRes.rows.map((message) => message.id);

    let joinRequests = [];
    let participants = [];
    let roomEvents = [];
    if (snapshot.room_type === "group") {
      const eventResult = await db.execute({
        sql: `SELECT id, event_type, actor_type, actor_session_id,
                     subject_session_id, created_at
              FROM room_events
              WHERE room_id = ? AND id > ? AND created_at >= ?
              ORDER BY id ASC
              LIMIT 100`,
        args: [roomId, afterEventId, memberJoinedAt],
      });
      roomEvents = eventResult.rows.map((event) => ({
        id: event.id,
        type: event.event_type,
        actorType: event.actor_type,
        actorSessionId: event.actor_session_id,
        subjectSessionId: event.subject_session_id,
        createdAt: event.created_at,
      }));
    }
    if ((isHost || myCohost) && snapshot.room_status === "active") {
      if ((isHost || myCohost) && url.searchParams.get("includeRequests") === "1") {
        const requestResult = await db.execute({
          sql: `SELECT session_id, created_at, last_seen FROM room_join_requests
                WHERE room_id = ? AND status = 'pending'
                ORDER BY created_at ASC
                LIMIT 50`,
          args: [roomId],
        });
        const requestNow = Date.now();
        const staleRequestIds = requestResult.rows
          .filter(
            (request) =>
              Number(request.last_seen || request.created_at) <=
              requestNow - HEARTBEAT_TIMEOUT_MS
          )
          .map((request) => request.session_id);
        if (staleRequestIds.length > 0) {
          await db.execute({
            sql: `UPDATE room_join_requests
                  SET status = 'cancelled', decided_at = ?
                  WHERE room_id = ? AND status = 'pending'
                    AND session_id IN (${staleRequestIds.map(() => "?").join(", ")})`,
            args: [requestNow, roomId, ...staleRequestIds],
          });
        }
        const staleSet = new Set(staleRequestIds);
        joinRequests = requestResult.rows
          .filter((request) => !staleSet.has(request.session_id))
          .map((request) => ({
            sessionId: request.session_id,
            createdAt: request.created_at,
          }));
      }

      const participantResult = await db.execute({
        sql: `SELECT session_id, joined_at, last_seen, mic_blocked, camera_blocked, is_cohost, chat_blocked
              FROM room_members
              WHERE room_id = ? AND left_at IS NULL
              ORDER BY joined_at ASC`,
        args: [roomId],
      });
      const now = Date.now();
      participants = participantResult.rows.map((participant) => ({
        sessionId: participant.session_id,
        id: String(participant.session_id).slice(0, 8),
        joinedAt: participant.joined_at,
        online: Number(participant.last_seen) >= now - HEARTBEAT_TIMEOUT_MS,
        micBlocked: Number(participant.mic_blocked) === 1,
        cameraBlocked: Number(participant.camera_blocked) === 1,
        isCohost: Number(participant.is_cohost) === 1,
        chatBlocked: Number(participant.chat_blocked) === 1,
        isHost: String(participant.session_id) === String(snapshot.host_session_id),
      }));
    }

    return json({
      roomStatus: snapshot.room_status,
      closedBy: snapshot.closed_by
        ? snapshot.closed_by === "admin"
          ? "admin"
          : snapshot.closed_by === sessionId
          ? "you"
          : "other"
        : null,
      roomType: snapshot.room_type,
      roomName: snapshot.name,
      isHost,
      locked: Number(snapshot.locked) === 1,
      myMicBlocked,
      myCameraBlocked,
      myChatBlocked,
      audioLocked: Number(snapshot.audio_locked) === 1,
      chatLocked: Number(snapshot.chat_locked) === 1,
      myCohost,
      participantCount:
        snapshot.room_type === "group" ? Number(snapshot.participant_count) : null,
      roomEvents,
      joinRequests,
      participants,
      reactions,
      messageIds,
      messages: msgsRes.rows
        .filter((message) => message.id !== null)
        .map((message) => ({
          id: message.id,
          sender_id: message.sender_id,
          body: message.body,
          created_at: message.created_at,
          kind: message.message_kind || "text",
          media: message.media_id
            ? {
                id: message.media_id,
                mimeType: message.media_mime,
                byteSize: Number(message.media_bytes) || 0,
                durationMs: message.media_duration === null
                  ? null
                  : Number(message.media_duration) || 0,
              }
            : null,
        })),
    });
  }

  if (req.method === "POST") {
    const originError = rejectCrossOrigin(req);
    if (originError) return originError;
    const contentTypeError = requireJson(req);
    if (contentTypeError) return contentTypeError;
    const bodySizeError = requireBodySize(req);
    if (bodySizeError) return bodySizeError;

    const limitedBySession = rateLimit(req, "messages-send", 30, 60_000, sessionId);
    if (!limitedBySession.ok) return tooManyRequests(limitedBySession.retryAfter);
    const limitedByIp = rateLimit(req, "messages-send-ip", 120, 60_000);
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

    const roomId = typeof payload.roomId === "string" ? payload.roomId : "";
    const cleanText = typeof payload.body === "string" ? payload.body.trim() : "";
    const kind =
      payload.kind === "sticker" || payload.kind === "image" || payload.kind === "voice"
        ? payload.kind
        : "text";
    const mediaId = typeof payload.mediaId === "string" ? payload.mediaId : "";
    const needsMedia = kind === "image" || kind === "voice";
    const mediaIdPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    const invalidBody =
      !roomId ||
      roomId.length > 100 ||
      cleanText.length > 1000 ||
      (kind === "text" && !cleanText) ||
      (kind === "sticker" && (!cleanText || cleanText.length > 32)) ||
      (needsMedia && !mediaIdPattern.test(mediaId));

    if (invalidBody) {
      return json({ error: "Invalid message" }, { status: 400 });
    }

    const lockResult = await db.execute({
      sql: `SELECT r.audio_locked, r.chat_locked, r.host_session_id,
                   m.mic_blocked, m.chat_blocked, m.is_cohost
            FROM rooms r
            LEFT JOIN room_members m
              ON m.room_id = r.id AND m.session_id = ? AND m.left_at IS NULL
            WHERE r.id = ? LIMIT 1`,
      args: [sessionId, roomId],
    });
    const lockRoom = lockResult.rows[0];
    const isModerator =
      lockRoom &&
      (String(lockRoom.host_session_id) === sessionId || Number(lockRoom.is_cohost) === 1);
    if (
      kind === "voice" &&
      lockRoom &&
      !isModerator &&
      (Number(lockRoom.audio_locked) === 1 || Number(lockRoom.mic_blocked) === 1)
    ) {
      return json({ error: "The host muted voice notes in this room." }, { status: 403 });
    }
    if (
      lockRoom &&
      !isModerator &&
      (Number(lockRoom.chat_locked) === 1 || Number(lockRoom.chat_blocked) === 1)
    ) {
      return json({ error: "Chat is turned off for you in this room." }, { status: 403 });
    }

    // The sender is always the authenticated session, never client-supplied input.
    const now = Date.now();
    const mediaGuard = needsMedia
      ? `AND EXISTS (
           SELECT 1 FROM message_media mm
           WHERE mm.id = ? AND mm.room_id = r.id AND mm.sender_session_id = ?
             AND mm.kind = ?
             AND NOT EXISTS (
               SELECT 1 FROM messages linked WHERE linked.media_id = mm.id
             )
         )`
      : "";
    const mediaArgs = needsMedia ? [mediaId, sessionId, kind] : [];

    const results = await db.batch(
      [
        {
          sql: `UPDATE room_members SET last_seen = ?, disconnect_requested_at = NULL
                WHERE room_id = ? AND session_id = ? AND left_at IS NULL
                  AND EXISTS (
                    SELECT 1 FROM rooms
                    WHERE id = ? AND room_type = 'group' AND status = 'active'
                  )`,
          args: [now, roomId, sessionId, roomId],
        },
        {
          sql: `INSERT INTO messages (room_id, sender_id, body, created_at, kind, media_id)
                SELECT ?, ?, ?, ?, ?, ?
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
                    ${mediaGuard}
                )
                RETURNING id, sender_id, body, created_at, kind, media_id`,
          args: [
            roomId,
            sessionId,
            cleanText,
            now,
            kind,
            needsMedia ? mediaId : null,
            roomId,
            sessionId,
            sessionId,
            sessionId,
            ...mediaArgs,
          ],
        },
      ],
      "write"
    );

    const inserted = results[1].rows[0];
    if (inserted) {
      let media = null;
      if (inserted.media_id) {
        const mediaResult = await db.execute({
          sql: `SELECT mime_type, byte_size, duration_ms
                FROM message_media WHERE id = ? LIMIT 1`,
          args: [inserted.media_id],
        });
        const stored = mediaResult.rows[0];
        if (stored) {
          media = {
            id: inserted.media_id,
            mimeType: stored.mime_type,
            byteSize: Number(stored.byte_size) || 0,
            durationMs:
              stored.duration_ms === null ? null : Number(stored.duration_ms) || 0,
          };
        }
      }
      return json({ message: { ...inserted, media } }, { status: 201 });
    }

    const roomRes = await db.execute({
      sql: "SELECT status FROM rooms WHERE id = ?",
      args: [roomId],
    });
    if (roomRes.rows.length === 0) {
      return json(
        { error: "This conversation has ended and its room data was deleted." },
        { status: 404 }
      );
    }
    if (roomRes.rows[0].status !== "active") {
      return json({ error: "Room closed" }, { status: 409 });
    }
    return json({ error: "Forbidden" }, { status: 403 });
  }

  return methodNotAllowed("GET, POST");
}
