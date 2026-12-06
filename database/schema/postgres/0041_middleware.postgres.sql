ALTER TABLE monitors DROP CONSTRAINT IF EXISTS monitors_type_check;
ALTER TABLE monitors ADD CONSTRAINT monitors_type_check CHECK (type IN ('http','http_chain','tcp','udp','icmp','push','agent','dns','tls','websocket','redis','postgres','mysql','grpc','smtp','imap','mqtt'));
