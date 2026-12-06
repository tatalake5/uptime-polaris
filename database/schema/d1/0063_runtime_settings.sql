CREATE TABLE runtime_settings (
  id TEXT PRIMARY KEY CHECK (id='main'),
  json TEXT NOT NULL,
  revision TEXT NOT NULL
);
INSERT INTO runtime_settings(id,json,revision) VALUES('main','{}','initial');
