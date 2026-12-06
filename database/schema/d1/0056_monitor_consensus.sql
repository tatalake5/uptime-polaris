CREATE TABLE agent_probe_jobs_consensus (
  run_id TEXT PRIMARY KEY,
  monitor_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  target TEXT NOT NULL,
  probe_type TEXT NOT NULL CHECK (probe_type IN ('http', 'tcp', 'udp', 'icmp')),
  method TEXT NOT NULL,
  options_json TEXT NOT NULL,
  expected_status TEXT NOT NULL,
  keyword TEXT,
  timeout_ms INTEGER NOT NULL,
  interval_sec INTEGER NOT NULL,
  scheduled_at INTEGER NOT NULL,
  source_version TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'leased', 'completed', 'expired')),
  lease_token TEXT,
  lease_until INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  observed_at INTEGER,
  status INTEGER,
  status_code INTEGER,
  latency_ms REAL,
  message TEXT,
  completed_at INTEGER,
  consumed_at INTEGER, check_ssl INTEGER NOT NULL DEFAULT 0, check_domain INTEGER NOT NULL DEFAULT 0, check_dns INTEGER NOT NULL DEFAULT 0, warn_days INTEGER NOT NULL DEFAULT 14, requested_addons_json TEXT NOT NULL DEFAULT '{}', addons_json TEXT,
  UNIQUE (monitor_id, agent_id, scheduled_at)
);

INSERT INTO agent_probe_jobs_consensus (run_id,monitor_id,agent_id,target,probe_type,method,options_json,expected_status,keyword,timeout_ms,interval_sec,scheduled_at,source_version,state,lease_token,lease_until,attempts,observed_at,status,status_code,latency_ms,message,completed_at,consumed_at,check_ssl,check_domain,check_dns,warn_days,requested_addons_json,addons_json) SELECT run_id,monitor_id,agent_id,target,probe_type,method,options_json,expected_status,keyword,timeout_ms,interval_sec,scheduled_at,source_version,state,lease_token,lease_until,attempts,observed_at,status,status_code,latency_ms,message,completed_at,consumed_at,check_ssl,check_domain,check_dns,warn_days,requested_addons_json,addons_json FROM agent_probe_jobs;

DROP TABLE agent_probe_jobs;

ALTER TABLE agent_probe_jobs_consensus RENAME TO agent_probe_jobs;

CREATE INDEX idx_agent_probe_jobs_poll
  ON agent_probe_jobs(agent_id, state, scheduled_at);

CREATE INDEX idx_agent_probe_jobs_latest
  ON agent_probe_jobs(monitor_id, state, completed_at DESC);

CREATE TABLE IF NOT EXISTS monitor_probe_samples (
  monitor_id TEXT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  scheduled_at BIGINT NOT NULL,
  source_version TEXT NOT NULL,
  observed_at BIGINT NOT NULL,
  status INTEGER NOT NULL CHECK (status IN (0,1,2)),
  latency_ms DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (monitor_id,node_id,scheduled_at)
);
CREATE INDEX IF NOT EXISTS idx_monitor_probe_samples_time ON monitor_probe_samples(observed_at);
