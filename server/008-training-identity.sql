-- Existing preferred handles remain suggestions. Only an explicit choice sets this.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS training_handle text;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS training_version integer NOT NULL DEFAULT 0;
