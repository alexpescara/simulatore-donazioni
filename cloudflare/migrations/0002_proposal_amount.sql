ALTER TABLE recipient_proposals
ADD COLUMN amount INTEGER CHECK (amount IS NULL OR amount BETWEEN 1 AND 200);
