Attempting to perform the InitializeDefaultDrives operation on the 'FileSystem' provider failed.
ALTER TABLE votes ADD COLUMN invalidated_at TEXT;
ALTER TABLE votes ADD COLUMN invalidated_by TEXT;
ALTER TABLE votes ADD COLUMN source_proposal_id TEXT REFERENCES recipient_proposals(id);
ALTER TABLE recipient_proposals ADD COLUMN invalidated_at TEXT;
ALTER TABLE recipient_proposals ADD COLUMN invalidated_by TEXT;

UPDATE votes
SET source_proposal_id = (
  SELECT p.id
  FROM recipient_proposals p
  JOIN recipients r ON r.proposal_id = p.id
  WHERE r.id = votes.recipient_id
    AND p.status = 'approved'
    AND p.created_at = votes.created_at
    AND p.amount = votes.amount
  LIMIT 1
)
WHERE EXISTS (
  SELECT 1 FROM recipient_proposals p
  JOIN recipients r ON r.proposal_id = p.id
  WHERE r.id = votes.recipient_id
    AND p.status = 'approved'
    AND p.created_at = votes.created_at
    AND p.amount = votes.amount
);

CREATE UNIQUE INDEX votes_source_proposal_idx ON votes(source_proposal_id) WHERE source_proposal_id IS NOT NULL;
CREATE INDEX votes_invalidated_idx ON votes(invalidated_at, created_at DESC);
CREATE INDEX proposals_invalidated_idx ON recipient_proposals(invalidated_at, created_at DESC);

