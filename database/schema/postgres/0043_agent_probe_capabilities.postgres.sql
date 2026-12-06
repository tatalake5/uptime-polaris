ALTER TABLE agent_probe_jobs DROP CONSTRAINT IF EXISTS agent_probe_jobs_probe_type_check;
ALTER TABLE agent_probe_jobs ADD CONSTRAINT agent_probe_jobs_probe_type_check CHECK (probe_type IN ('http','tcp','udp','icmp','dns','tls','websocket','http_chain','redis','postgres','mysql','grpc','smtp','imap','mqtt'));
