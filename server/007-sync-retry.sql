-- Reuse the partial queue index. Delayed rows count toward admission limits.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS retry_count integer NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS next_retry_at timestamptz;
