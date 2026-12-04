import { getDb } from "../_shared/_db.js";
import { hasAdminSession } from "../_shared/_admin.js";
import {
  HEARTBEAT_TIMEOUT_MS,
  VISITOR_ONLINE_WINDOW_MS,
} from "../_shared/_presence.js";
import {
  json,
  methodNotAllowed,
  rateLimit,
  tooManyRequests,
} from "../_shared/_security.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const HOURLY_POINTS = 24;
const DAILY_POINTS = 14;

function floorTo(value, size) {
  return Math.floor(Number(value) / size) * size;
}

function number(value) {
  return Number(value) || 0;
}

async function readUsageMetrics(db, firstHour, firstDay) {
  try {
    const result = await db.execute({
      sql: `SELECT bucket_kind, bucket_start, metric, value
            FROM usage_metrics
            WHERE (bucket_kind = 'hour' AND bucket_start >= ?)
               OR (bucket_kind = 'day' AND bucket_start >= ?)`,
      args: [firstHour, firstDay],
    });
    return result.rows;
  } catch (error) {
    if (String(error.message).toLowerCase().includes("no such table")) return null;
    throw error;
  }
}

async function readTotals(db) {
  try {
    const result = await db.execute({
      sql: `SELECT metric, SUM(value) AS value,
                   MIN(bucket_start) AS first_bucket
            FROM usage_metrics
            GROUP BY metric`,
    });
    const totals = {};
    let trackingSince = null;
    for (const row of result.rows) {
      totals[row.metric] = number(row.value);
      const first = number(row.first_bucket);
      if (first > 0 && (trackingSince === null || first < trackingSince)) {
        trackingSince = first;
      }
    }
    return { totals, trackingSince };
  } catch (error) {
    if (String(error.message).toLowerCase().includes("no such table")) {
      return { totals: {}, trackingSince: null };
    }
    throw error;
  }
}

export async function onRequest({ request: req, env }) {
  if (req.method !== "GET") return methodNotAllowed("GET");

  const limited = rateLimit(req, "admin-stats", 60, 60_000);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);

  if (!hasAdminSession(req, env)) {
    return json({ error: "Admin authentication required." }, { status: 401 });
  }

  const db = getDb(env);
  const now = Date.now();
  const currentHour = floorTo(now, HOUR_MS);
  const currentDay = floorTo(now, DAY_MS);
  const firstHour = currentHour - (HOURLY_POINTS - 1) * HOUR_MS;
  const firstDay = currentDay - (DAILY_POINTS - 1) * DAY_MS;

  let liveResult;
  try {
    liveResult = await db.execute({
      sql: `SELECT
              (SELECT COUNT(*) FROM rooms WHERE status = 'active') AS active_rooms,
              (SELECT COUNT(*) FROM rooms
                WHERE status = 'active' AND room_type = 'group') AS group_rooms,
              (SELECT COUNT(*) FROM rooms
                WHERE status = 'active' AND room_type = 'random') AS random_rooms,
              (SELECT COUNT(*) FROM rooms
                WHERE status = 'active' AND locked = 1) AS locked_rooms,
              (SELECT COUNT(*) FROM room_members
                WHERE left_at IS NULL) AS active_participants,
              (SELECT COUNT(*) FROM room_members
                WHERE left_at IS NULL AND last_seen >= ?) AS online_participants,
              (SELECT COUNT(*) FROM waiting_users) AS waiting_users,
              (SELECT COUNT(*) FROM room_join_requests
                WHERE status = 'pending') AS pending_requests,
              (SELECT COUNT(*) FROM messages) AS stored_messages,
              (SELECT COUNT(*) FROM message_media) AS stored_media,
              (SELECT COALESCE(SUM(byte_size), 0) FROM message_media) AS stored_media_bytes,
              (SELECT COUNT(DISTINCT session_id) FROM site_presence_tabs
                WHERE last_seen >= ?) AS online_visitors`,
      args: [now - HEARTBEAT_TIMEOUT_MS, now - VISITOR_ONLINE_WINDOW_MS],
    });
  } catch (error) {
    if (!String(error.message).toLowerCase().includes("no such table")) throw error;
    // Migration 007/008 may not be applied yet; keep the dashboard usable.
    liveResult = await db.execute({
      sql: `SELECT
              (SELECT COUNT(*) FROM rooms WHERE status = 'active') AS active_rooms,
              (SELECT COUNT(*) FROM rooms
                WHERE status = 'active' AND room_type = 'group') AS group_rooms,
              (SELECT COUNT(*) FROM rooms
                WHERE status = 'active' AND room_type = 'random') AS random_rooms,
              (SELECT COUNT(*) FROM rooms
                WHERE status = 'active' AND locked = 1) AS locked_rooms,
              (SELECT COUNT(*) FROM room_members
                WHERE left_at IS NULL) AS active_participants,
              (SELECT COUNT(*) FROM room_members
                WHERE left_at IS NULL AND last_seen >= ?) AS online_participants,
              (SELECT COUNT(*) FROM waiting_users) AS waiting_users,
              (SELECT COUNT(*) FROM room_join_requests
                WHERE status = 'pending') AS pending_requests,
              (SELECT COUNT(*) FROM messages) AS stored_messages,
              0 AS stored_media,
              0 AS stored_media_bytes,
              0 AS online_visitors`,
      args: [now - HEARTBEAT_TIMEOUT_MS],
    });
  }
  const live = liveResult.rows[0] || {};

  const topRoomsResult = await db.execute({
    sql: `SELECT r.id, COALESCE(r.name, 'Random chat') AS name, r.room_type,
                 r.locked, r.created_at,
                 (SELECT COUNT(*) FROM room_members m
                  WHERE m.room_id = r.id AND m.left_at IS NULL) AS participant_count,
                 (SELECT COUNT(*) FROM messages msg
                  WHERE msg.room_id = r.id) AS message_count
          FROM rooms r
          WHERE r.status = 'active'
          ORDER BY message_count DESC, r.created_at DESC
          LIMIT 5`,
  });

  const [metricRows, totalsResult] = await Promise.all([
    readUsageMetrics(db, firstHour, firstDay),
    readTotals(db),
  ]);

  const hourlyMap = new Map();
  const dailyMap = new Map();
  for (const row of metricRows || []) {
    if (row.bucket_kind === "hour") {
      hourlyMap.set(`${number(row.bucket_start)}:${row.metric}`, number(row.value));
    } else {
      dailyMap.set(`${number(row.bucket_start)}:${row.metric}`, number(row.value));
    }
  }

  const hourly = Array.from({ length: HOURLY_POINTS }, (_, index) => {
    const start = firstHour + index * HOUR_MS;
    const get = (metric) => hourlyMap.get(`${start}:${metric}`) || 0;
    return {
      start,
      messages: get("messages_sent"),
      joins: get("members_joined"),
      leaves: get("members_left"),
      rooms: get("rooms_created"),
      requests: get("join_requests"),
      approved: get("join_requests_approved"),
      rejected: get("join_requests_rejected"),
      cancelled: get("join_requests_cancelled"),
      waiting: get("waiting_users_joined"),
      closed: get("rooms_closed"),
    };
  });

  const daily = Array.from({ length: DAILY_POINTS }, (_, index) => {
    const start = firstDay + index * DAY_MS;
    const get = (metric) => dailyMap.get(`${start}:${metric}`) || 0;
    return {
      start,
      messages: get("messages_sent"),
      joins: get("members_joined"),
      leaves: get("members_left"),
      rooms: get("rooms_created"),
      requests: get("join_requests"),
      approved: get("join_requests_approved"),
      rejected: get("join_requests_rejected"),
      cancelled: get("join_requests_cancelled"),
      waiting: get("waiting_users_joined"),
      closed: get("rooms_closed"),
    };
  });

  const sum = (points, key) =>
    points.reduce((total, point) => total + number(point[key]), 0);
  const todayMap = new Map(
    (metricRows || [])
      .filter((row) => row.bucket_kind === "day" && number(row.bucket_start) === currentDay)
      .map((row) => [row.metric, number(row.value)])
  );

  const last24h = {
    messages: sum(hourly, "messages"),
    joins: sum(hourly, "joins"),
    leaves: sum(hourly, "leaves"),
    rooms: sum(hourly, "rooms"),
    requests: sum(hourly, "requests"),
    approved: sum(hourly, "approved"),
    rejected: sum(hourly, "rejected"),
    cancelled: sum(hourly, "cancelled"),
    waiting: sum(hourly, "waiting"),
    closed: sum(hourly, "closed"),
  };

  const today = {
    messages: todayMap.get("messages_sent") || 0,
    joins: todayMap.get("members_joined") || 0,
    leaves: todayMap.get("members_left") || 0,
    rooms: todayMap.get("rooms_created") || 0,
    requests: todayMap.get("join_requests") || 0,
    approved: todayMap.get("join_requests_approved") || 0,
    rejected: todayMap.get("join_requests_rejected") || 0,
    cancelled: todayMap.get("join_requests_cancelled") || 0,
    waiting: todayMap.get("waiting_users_joined") || 0,
    closed: todayMap.get("rooms_closed") || 0,
  };

  return json({
    generatedAt: now,
    trackingSince: totalsResult.trackingSince,
    metricsReady: metricRows !== null,
    live: {
      activeRooms: number(live.active_rooms),
      groupRooms: number(live.group_rooms),
      randomRooms: number(live.random_rooms),
      lockedRooms: number(live.locked_rooms),
      activeParticipants: number(live.active_participants),
      onlineParticipants: number(live.online_participants),
      waitingUsers: number(live.waiting_users),
      pendingRequests: number(live.pending_requests),
      storedMessages: number(live.stored_messages),
      storedMedia: number(live.stored_media),
      storedMediaBytes: number(live.stored_media_bytes),
      onlineVisitors: number(live.online_visitors),
    },
    totals: totalsResult.totals,
    last24h,
    today: { ...today, bucketStart: currentDay },
    series: { hourly, daily },
    topRooms: topRoomsResult.rows.map((row) => ({
      id: row.id,
      name: row.name,
      type: row.room_type,
      locked: number(row.locked) === 1,
      createdAt: number(row.created_at),
      participants: number(row.participant_count),
      messages: number(row.message_count),
    })),
  });
}
