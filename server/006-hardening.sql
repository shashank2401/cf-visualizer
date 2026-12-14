DELETE FROM refresh_rows WHERE problem IS NULL;
ALTER TABLE refresh_rows ALTER COLUMN problem SET NOT NULL;
CREATE INDEX IF NOT EXISTS signin_expiry ON signins(expires);
