// Applies migrations/014_video_calls.sql to the Turso database configured in
// .env (or the process environment). Safe to re-run.
// node scripts/apply-video-calls-migration.mjs
import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";

function loadEnvFile(path) {
  const values = {};
  let raw = "";
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return values;
  }
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

const env = { ...loadEnvFile(".env"), ...loadEnvFile(".dev.vars"), ...process.env };
const url = env.TURSO_DATABASE_URL;
const authToken = env.TURSO_AUTH_TOKEN;

if (!url || !authToken) {
  console.error("TURSO_DATABASE_URL and TURSO_AUTH_TOKEN must be set in .env or the environment.");
  process.exit(1);
}

const client = createClient({ url, authToken });
const sql = readFileSync(new URL("../migrations/014_video_calls.sql", import.meta.url), "utf8");

const statements = sql
  .split(";")
  .map((statement) => statement.trim())
  .filter(Boolean);

for (const statement of statements) {
  try {
    await client.execute(statement);
  } catch (error) {
    // Re-running the migration is harmless.
    if (!String(error.message).includes("duplicate column")) throw error;
  }
}

const rooms = await client.execute({ sql: "PRAGMA table_info(rooms)", args: [] });
const members = await client.execute({ sql: "PRAGMA table_info(room_members)", args: [] });
const tables = await client.execute({
  sql: "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'video_signals'",
  args: [],
});
const roomColumns = new Set(rooms.rows.map((row) => row.name));
const memberColumns = new Set(members.rows.map((row) => row.name));

if (
  !roomColumns.has("video_enabled") ||
  !roomColumns.has("audio_locked") ||
  !memberColumns.has("mic_blocked") ||
  !memberColumns.has("camera_blocked") ||
  tables.rows.length === 0
) {
  console.error("Migration ran but the video call schema is incomplete.");
  process.exit(1);
}

console.log("video calls are ready.");
