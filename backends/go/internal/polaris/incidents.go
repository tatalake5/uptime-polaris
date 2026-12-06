package polaris

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"
)

var incidentSchema = []string{
	`CREATE TABLE IF NOT EXISTS incidents(id TEXT PRIMARY KEY,title TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('investigating','identified','monitoring','resolved')),impact TEXT NOT NULL CHECK(impact IN ('none','minor','major','critical')),is_public INTEGER NOT NULL DEFAULT 0 CHECK(is_public IN (0,1)),monitor_ids TEXT NOT NULL DEFAULT '[]',created_at BIGINT NOT NULL,updated_at BIGINT NOT NULL,resolved_at BIGINT)`,
	`CREATE INDEX IF NOT EXISTS idx_incidents_public_updated ON incidents(is_public,updated_at DESC,id)`,
	`CREATE TABLE IF NOT EXISTS incident_updates(id TEXT PRIMARY KEY,incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,status TEXT NOT NULL CHECK(status IN ('investigating','identified','monitoring','resolved')),message TEXT NOT NULL,created_at BIGINT NOT NULL)`,
	`CREATE INDEX IF NOT EXISTS idx_incident_updates_timeline ON incident_updates(incident_id,created_at,id)`,
}

func (a *App) operationRoute(pattern string, public bool, h handler) {
	a.route(pattern, public, func(w http.ResponseWriter, r *http.Request) error {
		err := h(w, r)
		var safe *apiError
		if err != nil && !errors.As(err, &safe) {
			return failure("database_unavailable", 503)
		}
		return err
	})
}
func (a *App) incidentList(ctx context.Context, public bool) ([]Object, error) {
	query := "SELECT id,title,status,impact,is_public,monitor_ids,created_at,updated_at,resolved_at FROM incidents"
	if public {
		query += " WHERE is_public=1"
	}
	query += " ORDER BY updated_at DESC,id"
	rows, err := a.store.db.QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	out := []Object{}
	byID := map[string]Object{}
	for rows.Next() {
		var id, title, status, impact, ids string
		var visibility int
		var created, updated int64
		var resolved sql.NullInt64
		if err = rows.Scan(&id, &title, &status, &impact, &visibility, &ids, &created, &updated, &resolved); err != nil {
			rows.Close()
			return nil, err
		}
		var resolvedAt any
		if resolved.Valid {
			resolvedAt = resolved.Int64
		}
		var monitorIDs []string
		if err = json.Unmarshal([]byte(ids), &monitorIDs); err != nil {
			rows.Close()
			return nil, err
		}
		row := Object{"id": id, "title": title, "status": status, "impact": impact, "is_public": visibility == 1, "monitor_ids": monitorIDs, "created_at": created, "updated_at": updated, "resolved_at": resolvedAt, "updates": []any{}}
		out = append(out, row)
		byID[id] = row
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	query = "SELECT u.id,u.incident_id,u.status,u.message,u.created_at FROM incident_updates u JOIN incidents i ON i.id=u.incident_id"
	if public {
		query += " WHERE i.is_public=1"
	}
	query += " ORDER BY u.created_at,u.id"
	updates, err := a.store.db.QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer updates.Close()
	for updates.Next() {
		var id, incidentID, status, message string
		var created int64
		if err = updates.Scan(&id, &incidentID, &status, &message, &created); err != nil {
			return nil, err
		}
		if row := byID[incidentID]; row != nil {
			row["updates"] = append(array(row["updates"]), Object{"id": id, "incident_id": incidentID, "status": status, "message": message, "created_at": created})
		}
	}
	return out, updates.Err()
}
func (a *App) publicIncidents(r *http.Request) ([]Object, error) {
	monitors, err := a.operationsVisible(r)
	if err != nil {
		return nil, err
	}
	visible := map[string]Object{}
	for _, m := range monitors {
		visible[str(m, "id")] = Object{"id": m["id"], "num_id": m["num_id"], "name": m["name"]}
	}
	rows, err := a.incidentList(r.Context(), true)
	if err != nil {
		return nil, err
	}
	for _, i := range rows {
		ids := []string{}
		selected := []Object{}
		for _, id := range stringsOf(i["monitor_ids"]) {
			if m := visible[id]; m != nil {
				ids = append(ids, id)
				selected = append(selected, m)
			}
		}
		i["monitor_ids"] = ids
		i["monitors"] = selected
	}
	return rows, nil
}
func (a *App) incidentRoutes() {
	a.operationRoute("GET /api/admin/incidents", false, func(w http.ResponseWriter, r *http.Request) error {
		status, visibility := r.URL.Query().Get("status"), r.URL.Query().Get("is_public")
		if r.URL.Query().Has("status") && !contains(incidentStatuses, status) {
			return failure("invalid_incident_status", 400)
		}
		if r.URL.Query().Has("is_public") && visibility != "true" && visibility != "false" {
			return failure("invalid_incident_visibility", 400)
		}
		rows, err := a.incidentList(r.Context(), false)
		if err != nil {
			return err
		}
		out := []Object{}
		for _, i := range rows {
			if (status == "" || str(i, "status") == status) && (visibility == "" || boolean(i["is_public"]) == (visibility == "true")) {
				out = append(out, i)
			}
		}
		respond(w, 200, Object{"incidents": out})
		return nil
	})
	a.operationRoute("GET /api/admin/incidents/{id}", false, func(w http.ResponseWriter, r *http.Request) error {
		rows, err := a.incidentList(r.Context(), false)
		if err != nil {
			return err
		}
		for _, i := range rows {
			if str(i, "id") == r.PathValue("id") {
				respond(w, 200, Object{"incident": i})
				return nil
			}
		}
		return failure("not_found", 404)
	})
	for _, mode := range []string{"create", "patch", "update"} {
		method, path := "POST", "/api/admin/incidents"
		if mode == "patch" {
			method, path = "PATCH", path+"/{id}"
		}
		if mode == "update" {
			path += "/{id}/updates"
		}
		a.operationRoute(method+" "+path, false, func(w http.ResponseWriter, r *http.Request) error { return a.incidentWrite(w, r, mode) })
	}
	a.operationRoute("DELETE /api/admin/incidents/{id}", false, func(w http.ResponseWriter, r *http.Request) error {
		err := a.store.mutateDomain(r.Context(), domainIncidents, func(t *transaction) error {
			result, err := t.tx.Exec(a.store.query("DELETE FROM incidents WHERE id=?"), r.PathValue("id"))
			if err != nil {
				return err
			}
			n, err := result.RowsAffected()
			if err != nil {
				return err
			}
			if n == 0 {
				return failure("not_found", 404)
			}
			return t.put("config", "public-visibility", Object{"revision": uuid()})
		})
		if err != nil {
			return err
		}
		respond(w, 200, Object{"ok": true})
		return nil
	})
}
func (a *App) incidentWrite(w http.ResponseWriter, r *http.Request, mode string) error {
	r.Body = http.MaxBytesReader(w, r.Body, 65536)
	input, err := body(r)
	if err != nil {
		return err
	}
	if code := validateIncident(input, mode); code != "" {
		return failure(code, 400)
	}
	id := r.PathValue("id")
	if mode == "create" {
		id = uuid()
	}
	now := time.Now().Unix()
	err = a.store.mutateDomain(r.Context(), domainIncidents, func(t *transaction) error {
		if mode != "create" {
			var exists bool
			if err := t.tx.QueryRow(a.store.query("SELECT EXISTS(SELECT 1 FROM incidents WHERE id=?)"), id).Scan(&exists); err != nil {
				return err
			}
			if !exists {
				return failure("not_found", 404)
			}
		}
		for _, mid := range stringsOf(input["monitor_ids"]) {
			m, err := t.get("monitor", mid)
			if err != nil {
				return err
			}
			if m == nil {
				return failure("invalid_incident_monitors", 400)
			}
		}
		status := str(input, "status")
		if status == "" {
			status = "investigating"
		}
		var resolved any
		if status == "resolved" {
			resolved = now
		}
		if mode == "create" {
			impact := str(input, "impact")
			if impact == "" {
				impact = "minor"
			}
			visibility := 0
			if boolean(input["is_public"]) {
				visibility = 1
			}
			_, err := t.tx.Exec(a.store.query("INSERT INTO incidents(id,title,status,impact,is_public,monitor_ids,created_at,updated_at,resolved_at) VALUES(?,?,?,?,?,?,?,?,?)"), id, str(input, "title"), status, impact, visibility, encode(stringsOf(input["monitor_ids"])), now, now, resolved)
			if err != nil {
				return err
			}
		} else if mode == "patch" {
			keys := []string{}
			for k := range input {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			sets := []string{}
			params := []any{}
			for _, k := range keys {
				sets = append(sets, k+"=?")
				v := input[k]
				if k == "monitor_ids" {
					v = encode(stringsOf(v))
				}
				if k == "is_public" {
					v = 0
					if boolean(input[k]) {
						v = 1
					}
				}
				params = append(params, v)
			}
			fn := "MAX"
			if a.store.postgres {
				fn = "GREATEST"
			}
			sets = append(sets, "updated_at="+fn+"(updated_at,?)")
			params = append(params, now, id)
			if _, err := t.tx.Exec(a.store.query("UPDATE incidents SET "+strings.Join(sets, ",")+" WHERE id=?"), params...); err != nil {
				return err
			}
		} else {
			fn := "MAX"
			if a.store.postgres {
				fn = "GREATEST"
			}
			if _, err := t.tx.Exec(a.store.query("UPDATE incidents SET status=?,updated_at="+fn+"(updated_at,?),resolved_at=? WHERE id=?"), status, now, resolved, id); err != nil {
				return err
			}
		}
		if mode != "patch" {
			var count int64
			if err := t.tx.QueryRow(a.store.query("SELECT COUNT(*) FROM incident_updates WHERE incident_id=?"), id).Scan(&count); err != nil {
				return err
			}
			if _, err := t.tx.Exec(a.store.query("INSERT INTO incident_updates(id,incident_id,status,message,created_at) SELECT ?,id,?,?,updated_at FROM incidents WHERE id=?"), fmt.Sprintf("%s-%010d", id, count+1), status, str(input, "message"), id); err != nil {
				return err
			}
		}
		return t.put("config", "public-visibility", Object{"revision": uuid()})
	})
	if err != nil {
		return err
	}
	rows, err := a.incidentList(r.Context(), false)
	if err != nil {
		return err
	}
	for _, i := range rows {
		if str(i, "id") == id {
			code := 201
			if mode == "patch" {
				code = 200
			}
			respond(w, code, Object{"incident": i})
			return nil
		}
	}
	return failure("not_found", 404)
}
