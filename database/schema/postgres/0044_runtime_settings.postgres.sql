CREATE TABLE runtime_settings (
  id TEXT PRIMARY KEY CHECK (id='main'),
  json TEXT NOT NULL,
  revision TEXT NOT NULL
);
INSERT INTO runtime_settings(id,json,revision) VALUES('main','{}','initial');
CREATE UNIQUE INDEX idx_monitors_num_id ON monitors(num_id);
SELECT setval(pg_get_serial_sequence('monitors','num_id'),
  GREATEST(COALESCE((SELECT MAX(num_id) FROM monitors),1),(SELECT last_value FROM monitors_num_id_seq)),
  (SELECT is_called FROM monitors_num_id_seq) OR EXISTS(SELECT 1 FROM monitors));
