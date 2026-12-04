-- Lightweight, privacy-friendly "people online" presence. Every open tab sends
-- a heartbeat while the page is visible; stale rows are pruned automatically.
CREATE TABLE site_presence (
  session_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);

CREATE INDEX idx_site_presence_last_seen
  ON site_presence (last_seen);
