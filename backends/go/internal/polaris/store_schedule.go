package polaris

import "context"

const monitorBatch = 128

func (s *Store) documentInt(column, field string) string {
	return "CAST(COALESCE(" + s.jsonPath(column, field) + ",'0') AS BIGINT)"
}

func (s *Store) hotPathIndexes() []string {
	pending := " WHERE kind='outbox' AND " + s.jsonPath("data", "state") + "='pending'"
	return []string{
		"CREATE INDEX IF NOT EXISTS polaris_outbox_expiry ON polaris_documents(" + s.documentInt("data", "created_at") + ",id)" + pending,
		"CREATE INDEX IF NOT EXISTS polaris_active_monitors ON polaris_documents(id) WHERE kind='monitor' AND " + s.activeDocument("data"),
		"CREATE INDEX IF NOT EXISTS polaris_outbox_due ON polaris_documents(" + s.documentInt("data", "next_at") + "," + s.documentInt("data", "sequence") + ",id)" + pending,
		"CREATE INDEX IF NOT EXISTS polaris_outbox_head ON polaris_documents(COALESCE(" + s.jsonPath("data", "channel_id") + ",'') ," + s.outboxSource("data") + "," + s.documentInt("data", "sequence") + ",id)" + pending,
	}
}

func (s *Store) activeDocument(column string) string {
	return "CAST(" + s.jsonPath(column, "active") + " AS TEXT) IN ('true','1')"
}

func (s *Store) dueMonitors(ctx context.Context, now int64, limit int) ([]Object, error) {
	query := "SELECT m.data FROM polaris_documents m LEFT JOIN polaris_leases l ON l.id='monitor:' || m.id" +
		" WHERE m.kind='monitor' AND " + s.activeDocument("m.data") +
		" AND (l.id IS NULL OR (l.next_due<=? AND l.expires_at<=?)) ORDER BY COALESCE(l.next_due,0),m.id LIMIT ?"
	return s.selectDocuments(ctx, query, now, now, limit)
}
