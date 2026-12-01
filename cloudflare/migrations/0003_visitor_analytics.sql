Attempting to perform the InitializeDefaultDrives operation on the 'FileSystem' provider failed.
CREATE TABLE analytics_visitors (
  visitor_id TEXT PRIMARY KEY,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE analytics_conversions (
  visitor_id TEXT NOT NULL REFERENCES analytics_visitors(visitor_id) ON DELETE CASCADE,
  conversion_type TEXT NOT NULL CHECK (conversion_type IN ('participation', 'proposal')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (visitor_id, conversion_type)
);

CREATE TABLE analytics_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_cleanup_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO analytics_settings (id) VALUES (1);

CREATE INDEX analytics_visitors_last_seen_idx ON analytics_visitors (last_seen_at);
CREATE INDEX analytics_conversions_type_idx ON analytics_conversions (conversion_type, created_at);

