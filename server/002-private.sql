CREATE TABLE IF NOT EXISTS accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 preferred text, zone text NOT NULL DEFAULT 'UTC', created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS identities (
 issuer text, subject text, account uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 PRIMARY KEY(issuer,subject), UNIQUE(account,issuer)
);
CREATE TABLE IF NOT EXISTS signins (
 digest text PRIMARY KEY, state text NOT NULL, nonce text NOT NULL, verifier text NOT NULL,
 expires timestamptz NOT NULL DEFAULT now()+interval '10 minutes'
);
CREATE TABLE IF NOT EXISTS sessions (
 digest text PRIMARY KEY, account uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 csrf text NOT NULL, expires timestamptz NOT NULL DEFAULT now()+interval '14 days'
);
CREATE INDEX IF NOT EXISTS session_owner ON sessions(account);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS workspaces (
 account uuid REFERENCES accounts ON DELETE CASCADE, handle text, version int NOT NULL DEFAULT 1,
 document jsonb NOT NULL, updated timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account,handle)
);
