CREATE INDEX IF NOT EXISTS idx_monitors_active_created ON monitors(active, created_at);
CREATE INDEX IF NOT EXISTS idx_agents_active ON agents(active);
CREATE INDEX IF NOT EXISTS idx_agent_commands_terminal ON agent_commands(queued_at) WHERE state IN ('completed', 'expired');

DROP INDEX IF EXISTS idx_agent_probe_jobs_latest;
