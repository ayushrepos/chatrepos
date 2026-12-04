CREATE TABLE site_presence_tabs (
  client_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);

CREATE INDEX idx_site_presence_tabs_last_seen
  ON site_presence_tabs (last_seen);

CREATE INDEX idx_site_presence_tabs_session_seen
  ON site_presence_tabs (session_id, last_seen);
