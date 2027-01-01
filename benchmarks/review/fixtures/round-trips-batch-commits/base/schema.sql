CREATE TABLE sessions (
  id uuid PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expires_at_id_idx ON sessions (expires_at, id);
