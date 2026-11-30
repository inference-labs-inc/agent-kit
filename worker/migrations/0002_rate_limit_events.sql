CREATE TABLE IF NOT EXISTS rate_limit_events (
  key TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS rate_limit_events_key_at ON rate_limit_events (key, at);
