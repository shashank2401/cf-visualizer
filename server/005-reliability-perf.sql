ALTER TABLE profiles ADD COLUMN IF NOT EXISTS queued_by text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS peer_stats jsonb;
CREATE INDEX IF NOT EXISTS profiles_queued_by ON profiles(queued_by) WHERE state IN ('queued','syncing');
