ALTER TABLE agent_probe_jobs DROP CONSTRAINT IF EXISTS agent_probe_jobs_monitor_id_scheduled_at_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_probe_jobs_node_slot ON agent_probe_jobs(monitor_id,agent_id,scheduled_at);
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
