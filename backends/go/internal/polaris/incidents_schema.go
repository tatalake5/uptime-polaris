package polaris

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
)

func validateIncidentPostgres(ctx context.Context, tx *sql.Tx) error {
	expected := map[string]string{}
	for table, columns := range map[string][]string{"incidents": {"id", "title", "status", "impact", "is_public", "monitor_ids", "created_at", "updated_at", "resolved_at"}, "incident_updates": {"id", "incident_id", "status", "message", "created_at"}} {
		for _, column := range columns {
			kind := "text:NO"
			if column == "is_public" {
				kind = "integer:NO"
			}
			if column == "created_at" || column == "updated_at" {
				kind = "bigint:NO"
			}
			if column == "resolved_at" {
				kind = "bigint:YES"
			}
			expected[table+"."+column] = kind
		}
	}
	rows, err := tx.QueryContext(ctx, `SELECT table_name,column_name,data_type,is_nullable FROM information_schema.columns WHERE table_schema=current_schema() AND table_name IN ('incidents','incident_updates')`)
	if err != nil {
		return err
	}
	seen := 0
	for rows.Next() {
		var table, column, kind, nullable string
		if err = rows.Scan(&table, &column, &kind, &nullable); err != nil {
			rows.Close()
			return err
		}
		if expected[table+"."+column] != kind+":"+nullable {
			rows.Close()
			return fmt.Errorf("incompatible incident schema")
		}
		seen++
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	if seen != len(expected) {
		return fmt.Errorf("incomplete incident schema")
	}
	constraints, err := tx.QueryContext(ctx, `SELECT c.relname,pg_get_constraintdef(k.oid) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relname IN ('incidents','incident_updates') AND k.contype <> 'n'`)
	if err != nil {
		return err
	}
	defer constraints.Close()
	status := `CHECK ((status = ANY (ARRAY['investigating'::text, 'identified'::text, 'monitoring'::text, 'resolved'::text])))`
	wanted := map[string]bool{"incidents:PRIMARY KEY (id)": true, "incident_updates:PRIMARY KEY (id)": true, "incidents:" + status: true, "incident_updates:" + status: true, `incidents:CHECK ((impact = ANY (ARRAY['none'::text, 'minor'::text, 'major'::text, 'critical'::text])))`: true, `incidents:CHECK ((is_public = ANY (ARRAY[0, 1])))`: true, `incident_updates:FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE`: true}
	for constraints.Next() {
		var table, definition string
		if err = constraints.Scan(&table, &definition); err != nil {
			return err
		}
		key := table + ":" + strings.TrimSpace(definition)
		if !wanted[key] {
			return fmt.Errorf("incompatible incident constraint: %s", key)
		}
		delete(wanted, key)
	}
	if err = constraints.Err(); err != nil {
		return err
	}
	if len(wanted) != 0 {
		return fmt.Errorf("missing incident constraints")
	}
	return nil
}
