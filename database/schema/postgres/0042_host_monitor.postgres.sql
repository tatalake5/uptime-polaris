ALTER TABLE agents ADD COLUMN IF NOT EXISTS has_ipv4 INTEGER NOT NULL DEFAULT 0 CHECK (has_ipv4 IN (0,1));
ALTER TABLE agents ADD COLUMN IF NOT EXISTS has_ipv6 INTEGER NOT NULL DEFAULT 0 CHECK (has_ipv6 IN (0,1));
ALTER TABLE agents ADD COLUMN IF NOT EXISTS billing_amount DOUBLE PRECISION CHECK (billing_amount >= 0);
ALTER TABLE agents ADD COLUMN IF NOT EXISTS billing_currency TEXT DEFAULT 'USD';
ALTER TABLE agents ADD COLUMN IF NOT EXISTS billing_cycle TEXT CHECK (billing_cycle IN ('monthly','quarterly','semiannual','annual','biennial','triennial','one_time','free'));
ALTER TABLE agents ADD COLUMN IF NOT EXISTS billing_expires_at TEXT;
ALTER TABLE agents ADD COLUMN IF NOT EXISTS billing_auto_renew INTEGER NOT NULL DEFAULT 0 CHECK (billing_auto_renew IN (0,1));
ALTER TABLE agents ADD COLUMN IF NOT EXISTS billing_alert_days INTEGER CHECK (billing_alert_days BETWEEN 0 AND 365);
ALTER TABLE agents ADD COLUMN IF NOT EXISTS billing_public INTEGER NOT NULL DEFAULT 0 CHECK (billing_public IN (0,1));
ALTER TABLE agents ADD COLUMN IF NOT EXISTS traffic_quota_bytes BIGINT CHECK (traffic_quota_bytes BETWEEN 0 AND 9007199254740991);
ALTER TABLE agents ADD COLUMN IF NOT EXISTS traffic_quota_mode TEXT NOT NULL DEFAULT 'both' CHECK (traffic_quota_mode IN ('both','tx','rx'));
ALTER TABLE agents ADD COLUMN IF NOT EXISTS traffic_reset_day INTEGER NOT NULL DEFAULT 1 CHECK (traffic_reset_day BETWEEN 1 AND 28);
ALTER TABLE agents ADD COLUMN IF NOT EXISTS traffic_alert_percent DOUBLE PRECISION CHECK (traffic_alert_percent BETWEEN 1 AND 100);

CREATE TABLE IF NOT EXISTS agent_traffic_state (
  agent_id TEXT PRIMARY KEY REFERENCES agents(id) ON DELETE CASCADE,
  cycle_start BIGINT NOT NULL, cycle_end BIGINT NOT NULL, reset_day INTEGER NOT NULL,
  last_observed_at BIGINT NOT NULL, last_tx DOUBLE PRECISION NOT NULL, last_rx DOUBLE PRECISION NOT NULL,
  tx_bytes DOUBLE PRECISION NOT NULL DEFAULT 0, rx_bytes DOUBLE PRECISION NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS agent_host_alerts (
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL, created_at BIGINT NOT NULL,
  PRIMARY KEY (agent_id,event_key)
);
CREATE TABLE IF NOT EXISTS agent_latency_targets (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  protocol TEXT NOT NULL CHECK (protocol IN ('tcp','icmp')),
  host TEXT NOT NULL, port INTEGER,
  interval_seconds INTEGER NOT NULL DEFAULT 60 CHECK (interval_seconds BETWEEN 15 AND 3600),
  timeout_ms INTEGER NOT NULL DEFAULT 3000 CHECK (timeout_ms BETWEEN 500 AND 15000),
  agent_ids TEXT NOT NULL DEFAULT '[]',
  is_public INTEGER NOT NULL DEFAULT 1 CHECK (is_public IN (0,1)),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  CHECK ((protocol='tcp' AND port BETWEEN 1 AND 65535 AND port IS NOT NULL) OR (protocol='icmp' AND port IS NULL))
);
CREATE TABLE IF NOT EXISTS agent_latency_samples (
  id TEXT PRIMARY KEY,
  target_id TEXT NOT NULL REFERENCES agent_latency_targets(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  latency_ms DOUBLE PRECISION,
  success INTEGER NOT NULL CHECK (success IN (0,1)),
  error TEXT, checked_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agent_latency_samples_series ON agent_latency_samples(agent_id,target_id,checked_at);
CREATE INDEX IF NOT EXISTS idx_agent_latency_samples_retention ON agent_latency_samples(checked_at);

ALTER TABLE agent_probe_jobs ADD COLUMN IF NOT EXISTS latency_target_id TEXT REFERENCES agent_latency_targets(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_agent_probe_jobs_latency ON agent_probe_jobs(latency_target_id,agent_id,scheduled_at);
UPDATE agents SET has_ipv4=CASE WHEN EXISTS (SELECT 1 FROM machine_live m WHERE m.agent_id=agents.id AND m.public_ip LIKE '%.%') THEN 1 ELSE 0 END, has_ipv6=CASE WHEN EXISTS (SELECT 1 FROM machine_live m WHERE m.agent_id=agents.id AND (m.public_ipv6 LIKE '%:%' OR m.public_ip LIKE '%:%')) THEN 1 ELSE 0 END;
