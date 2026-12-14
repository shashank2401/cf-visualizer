CREATE TABLE IF NOT EXISTS upstream_state (
 singleton boolean PRIMARY KEY CHECK(singleton),
 cooldown_until timestamptz NOT NULL DEFAULT '-infinity',
 updated timestamptz NOT NULL DEFAULT now()
);
