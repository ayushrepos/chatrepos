import { getDb } from "../_shared/_db.js";

export async function onRequest({ request, env }) {
  if (request.method !== "GET") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  if (!env?.TURSO_DATABASE_URL || !env?.TURSO_AUTH_TOKEN) {
    return Response.json(
      { status: "error", code: "database_binding_missing" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  let db;
  try {
    db = getDb(env);
    await db.execute("SELECT 1");
  } catch (error) {
    console.error("Database health check could not connect to Turso.", error);
    return Response.json(
      { status: "error", code: "database_unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    await db.batch(
      [
        "SELECT id, user_a, user_b, status, room_type, code, host_session_id FROM rooms LIMIT 0",
        `SELECT room_id, session_id, joined_at, last_seen, left_at, client_id,
                disconnect_requested_at FROM room_members LIMIT 0`,
        "SELECT room_id, session_id, status, created_at, decided_at FROM room_join_requests LIMIT 0",
        "SELECT session_id, created_at FROM waiting_users LIMIT 0",
        "SELECT id, room_id, sender_id, body, created_at FROM messages LIMIT 0",
      ].map((sql) => ({ sql, args: [] })),
      "read"
    );
  } catch (error) {
    console.error("Database health check found an incomplete schema.", error);
    return Response.json(
      { status: "error", code: "database_schema_incomplete" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  return Response.json(
    { status: "ok", database: "connected", schema: "ready" },
    { headers: { "Cache-Control": "no-store" } }
  );
}
