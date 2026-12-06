CREATE INDEX IF NOT EXISTS idx_agent_probe_jobs_active ON agent_probe_jobs(agent_id, scheduled_at) WHERE state IN ('pending', 'leased');
CREATE INDEX IF NOT EXISTS idx_agent_probe_jobs_observed ON agent_probe_jobs(monitor_id, agent_id, state, observed_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_commands_active ON agent_commands(agent_id, queued_at) WHERE state IN ('pending', 'leased');
CREATE INDEX IF NOT EXISTS idx_agent_host_alerts_created ON agent_host_alerts(created_at);
CREATE INDEX IF NOT EXISTS idx_machine_history_bucket ON machine_history(bucket_ts);

CREATE INDEX IF NOT EXISTS idx_agent_probe_jobs_expired ON agent_probe_jobs(scheduled_at) WHERE state='expired';
CREATE INDEX IF NOT EXISTS idx_agent_probe_jobs_deadline ON agent_probe_jobs((scheduled_at + interval_sec)) WHERE state IN ('pending', 'leased');
CREATE INDEX IF NOT EXISTS idx_agent_probe_jobs_completed ON agent_probe_jobs(completed_at) WHERE state='completed';

DROP INDEX IF EXISTS idx_agent_latency_samples_series;
CREATE INDEX idx_agent_latency_samples_series ON agent_latency_samples(agent_id, target_id, checked_at, id);
