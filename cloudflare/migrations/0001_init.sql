CREATE TABLE campaigns (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  title TEXT NOT NULL DEFAULT 'Una scelta',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'closed')),
  duration_days INTEGER NOT NULL DEFAULT 30 CHECK (duration_days BETWEEN 1 AND 365),
  starts_at TEXT,
  closes_at TEXT,
  closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO campaigns (id) VALUES (1);

CREATE TABLE recipients (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE,
  name_it TEXT NOT NULL,
  name_en TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('category', 'approved')),
  active INTEGER NOT NULL DEFAULT 1,
  proposal_id TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE recipient_proposals (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 2 AND 100),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  reviewed_at TEXT,
  reviewed_by TEXT
);
CREATE TABLE votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient_id TEXT NOT NULL REFERENCES recipients(id),
  amount INTEGER NOT NULL CHECK (amount BETWEEN 1 AND 200),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE admin_audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_email TEXT NOT NULL,
  action TEXT NOT NULL,
  record_type TEXT NOT NULL,
  record_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX votes_created_at_idx ON votes (created_at DESC, id DESC);
CREATE INDEX votes_recipient_idx ON votes (recipient_id);
CREATE INDEX proposals_pending_idx ON recipient_proposals (created_at) WHERE status = 'pending';

INSERT INTO recipients (id,slug,name_it,name_en,kind) VALUES
 ('environment','environment','Ambiente','Environment','category'),
 ('science','science','Ricerca scientifica','Scientific research','category'),
 ('health','health','Salute','Health','category'),
 ('education','education','Infanzia e istruzione','Children and education','category'),
 ('humanitarian','humanitarian','Aiuto umanitario','Humanitarian aid','category'),
 ('animals','animals','Protezione degli animali','Animal protection','category');
