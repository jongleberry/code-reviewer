CREATE TABLE report_result_rows (
  report_id UUID NOT NULL REFERENCES reports (id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (report_id, ordinal)
);
