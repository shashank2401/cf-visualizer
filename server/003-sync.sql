CREATE TABLE IF NOT EXISTS refresh_rows (
 handle text REFERENCES profiles ON DELETE CASCADE, id bigint, problem text REFERENCES problems,
 sent timestamptz NOT NULL, data jsonb NOT NULL, PRIMARY KEY(handle,id)
);
