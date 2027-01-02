CREATE TABLE folders (
  id uuid PRIMARY KEY,
  parent_id uuid REFERENCES folders (id),
  name text NOT NULL
);
CREATE INDEX folders_parent_id_id_idx ON folders (parent_id, id);
