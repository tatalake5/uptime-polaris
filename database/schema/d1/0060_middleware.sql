CREATE TABLE saved_middleware_agent_uptime AS SELECT * FROM agent_uptime_daily;
CREATE TABLE saved_middleware_probe_samples AS SELECT * FROM monitor_probe_samples;
DROP TABLE agent_uptime_daily;
DROP TABLE monitor_probe_samples;

CREATE TABLE monitors_middleware (
  id TEXT PRIMARY KEY,
  num_id INTEGER,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('http','http_chain','tcp','udp','icmp','push','agent','dns','tls','websocket','redis','postgres','mysql','grpc','smtp','imap','mqtt')),
  target TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'GET',
  expected_status TEXT NOT NULL DEFAULT '200-299',
  keyword TEXT,
  interval_sec INTEGER NOT NULL DEFAULT 60,
  timeout_ms INTEGER NOT NULL DEFAULT 10000,
  warn_days INTEGER NOT NULL DEFAULT 14,
  check_ssl INTEGER NOT NULL DEFAULT 0,
  check_domain INTEGER NOT NULL DEFAULT 0,
  check_dns INTEGER NOT NULL DEFAULT 0,
  options_json TEXT NOT NULL DEFAULT '{}',
  push_token TEXT,
  group_id TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  agent_id TEXT REFERENCES agents(id) ON DELETE RESTRICT,
  is_public INTEGER NOT NULL DEFAULT 1 CHECK (is_public IN (0,1))
);
INSERT INTO monitors_middleware (id,num_id,name,type,target,method,expected_status,keyword,interval_sec,timeout_ms,warn_days,check_ssl,check_domain,check_dns,options_json,push_token,group_id,active,created_at,updated_at,agent_id,is_public)
SELECT id,num_id,name,type,target,method,expected_status,keyword,interval_sec,timeout_ms,warn_days,check_ssl,check_domain,check_dns,options_json,push_token,group_id,active,created_at,updated_at,agent_id,is_public FROM monitors;
DROP TABLE monitors;
ALTER TABLE monitors_middleware RENAME TO monitors;
CREATE UNIQUE INDEX idx_monitors_num_id ON monitors(num_id);
CREATE INDEX idx_monitors_push_token ON monitors(push_token);
CREATE UNIQUE INDEX idx_monitors_push_token_unique ON monitors(push_token) WHERE push_token IS NOT NULL;
CREATE INDEX idx_monitors_agent_id ON monitors(agent_id);
CREATE INDEX idx_monitors_public_active ON monitors(is_public,active);

CREATE TABLE agent_uptime_daily (
  monitor_id TEXT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  total INTEGER NOT NULL,
  up INTEGER NOT NULL,
  warn INTEGER NOT NULL,
  last_minute_ts INTEGER NOT NULL,
  PRIMARY KEY (monitor_id,day)
) WITHOUT ROWID;
INSERT INTO agent_uptime_daily SELECT * FROM saved_middleware_agent_uptime;
DROP TABLE saved_middleware_agent_uptime;

CREATE TABLE monitor_probe_samples (
  monitor_id TEXT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  scheduled_at BIGINT NOT NULL,
  source_version TEXT NOT NULL,
  observed_at BIGINT NOT NULL,
  status INTEGER NOT NULL CHECK (status IN (0,1,2)),
  latency_ms DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (monitor_id,node_id,scheduled_at)
);
INSERT INTO monitor_probe_samples SELECT * FROM saved_middleware_probe_samples;
DROP TABLE saved_middleware_probe_samples;
CREATE INDEX idx_monitor_probe_samples_time ON monitor_probe_samples(observed_at);
