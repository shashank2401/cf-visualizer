CREATE TABLE IF NOT EXISTS profiles(
 handle text PRIMARY KEY CHECK(handle=lower(handle)), info jsonb,
 state text NOT NULL CHECK(state IN ('queued','syncing','complete','failed')),
 requested timestamptz NOT NULL DEFAULT now(), updated timestamptz,
 reconciled timestamptz, cursor_page int NOT NULL DEFAULT 1,
 error text, progress int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS queue ON profiles(requested) WHERE state='queued';
CREATE TABLE IF NOT EXISTS problems(
 key text PRIMARY KEY, data jsonb NOT NULL, catalog boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS submissions(
 handle text REFERENCES profiles ON DELETE CASCADE, id bigint, problem text NOT NULL REFERENCES problems,
 sent timestamptz NOT NULL, data jsonb NOT NULL, PRIMARY KEY(handle,id)
);
CREATE INDEX IF NOT EXISTS history ON submissions(handle,sent DESC,id DESC);
CREATE TABLE IF NOT EXISTS contests(id integer PRIMARY KEY, name text NOT NULL);
CREATE TABLE IF NOT EXISTS ratings(
 handle text REFERENCES profiles ON DELETE CASCADE, contest integer REFERENCES contests,
 changed timestamptz NOT NULL, data jsonb NOT NULL, PRIMARY KEY(handle,contest)
);
CREATE TABLE IF NOT EXISTS catalog_sync(singleton boolean PRIMARY KEY CHECK(singleton), updated timestamptz);
