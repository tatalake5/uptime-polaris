package polaris

import (
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"
)

func operationsFixtures(t *testing.T) Object {
	t.Helper()
	data, err := os.ReadFile("../../../../test/operations/fixtures.json")
	if err != nil {
		t.Fatal(err)
	}
	var out Object
	if err = json.Unmarshal(data, &out); err != nil {
		t.Fatal(err)
	}
	return out
}
func TestStatusOperationsFixtures(t *testing.T) {
	for value, want := range map[float64]string{1e-7: "1e-7", 1e21: "1e+21", 1e-6: "0.000001", 1000000: "1000000", 0: "0"} {
		if prometheusNumber(value) != want {
			t.Fatal("number format", value)
		}
	}
	fixture := operationsFixtures(t)
	for _, raw := range array(fixture["validation"]) {
		row := object(raw)
		t.Run(str(row, "name"), func(t *testing.T) {
			if actual := validateIncident(object(row["input"]), str(row, "mode")); actual != str(row, "error") {
				t.Fatalf("%q != %q", actual, str(row, "error"))
			}
		})
	}
	for _, raw := range array(fixture["badgeQueries"]) {
		row := object(raw)
		params, _ := url.ParseQuery(str(row, "query"))
		o, code := parseBadgeOptions(params)
		if code != str(row, "error") {
			t.Fatalf("badge query: %s", code)
		}
		if code == "" && (o.metric != str(row, "metric") || o.style != str(row, "style")) {
			t.Fatal(o)
		}
	}
	for _, raw := range array(fixture["badges"]) {
		row := object(raw)
		value, color := badgeValue(str(row, "metric"), array(row["statuses"]), array(row["percentages"]))
		svg := renderBadge(str(row, "label"), value, color, str(row, "style"))
		if svg != str(row, "svg") {
			t.Fatalf("SVG mismatch\n%s\n%s", svg, str(row, "svg"))
		}
		if outputEtag(svg) != str(row, "etag") {
			t.Fatal("ETag mismatch")
		}
		if !etagMatches(`"old", `+str(row, "etag"), outputEtag(svg)) {
			t.Fatal("ETag comparison")
		}
		assertOperationsXML(t, svg)
	}
	if actual := renderPrometheus(metricsFamilies(object(fixture["snapshot"]))); actual != str(fixture, "prometheus") {
		t.Fatalf("Prometheus mismatch\n%s", actual)
	}
	incidents := []Object{}
	for _, raw := range array(fixture["incidents"]) {
		incidents = append(incidents, object(raw))
	}
	for _, format := range []string{"rss", "atom"} {
		meta := clone(object(fixture["metadata"]))
		meta["path"] = "/api/public/feed." + format
		actual := renderFeed(format, meta, incidents)
		if actual != str(fixture, format) {
			t.Fatalf("%s mismatch\n%s", format, actual)
		}
		assertOperationsXML(t, actual)
	}
	if canonicalJSON(Object{"z": "<>&", "a": "\u2028"}) != `{"a":"\u2028","z":"<>&"}` {
		t.Fatal("canonical JSON")
	}
}
func assertOperationsXML(t *testing.T, value string) {
	t.Helper()
	decoder := xml.NewDecoder(strings.NewReader(value))
	for {
		_, err := decoder.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
	}
}
func (s *testServer) operationsRaw(t *testing.T, path, auth, etag string) (*http.Response, string) {
	t.Helper()
	req, _ := http.NewRequest("GET", s.server.URL+path, nil)
	if auth != "" {
		req.Header.Set("Authorization", auth)
	}
	if etag != "" {
		req.Header.Set("If-None-Match", etag)
	}
	res, err := s.client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	return res, string(raw)
}
func TestStatusOperationsAPI(t *testing.T) { testStatusOperationsAPI(t, newTestServer(t)) }
func TestStatusOperationsPostgres(t *testing.T) {
	config := DefaultConfig()
	config.DataDir = t.TempDir()
	config.DatabaseURL = setupPostgresFixture(t)
	config.AdminToken = "operations-admin-token"
	config.SetupKey = "operations-setup-key"
	s := openTestServer(t, config)
	code, result := s.request(t, "POST", "/api/auth/setup", Object{"credential": config.SetupKey, "username": "operations-owner", "password": "operations-session-secret"}, false)
	expectStatus(t, code, 200, result)
	s.client.Jar, _ = cookiejar.New(nil)
	testStatusOperationsAPI(t, s)
}
func testStatusOperationsAPI(t *testing.T, s *testServer) {
	request := func(method, path string, input any, expected int) Object {
		t.Helper()
		code, result := s.request(t, method, path, input, true)
		expectStatus(t, code, expected, result)
		return result
	}
	for _, path := range []string{"/api/admin/incidents", "/api/admin/incidents/missing"} {
		code, result := s.request(t, "GET", path, nil, false)
		expectStatus(t, code, 401, result)
	}
	res, _ := s.operationsRaw(t, "/metrics", "", "")
	if res.StatusCode != 404 {
		t.Fatal(res.StatusCode)
	}
	settings := request("PUT", "/api/admin/settings", Object{"metrics.enabled": true, "metrics.token": "metrics-read-token-123"}, 200)
	if strings.Contains(encode(settings), "metrics-read-token-123") || object(settings["values"])["metrics.tokenConfigured"] != true {
		t.Fatal("token exposed")
	}
	for _, auth := range []string{"", "Bearer wrong", "metrics-read-token-123"} {
		res, _ = s.operationsRaw(t, "/metrics", auth, "")
		if res.StatusCode != 401 {
			t.Fatal(res.StatusCode)
		}
	}
	res, output := s.operationsRaw(t, "/metrics", "Bearer metrics-read-token-123", "")
	if res.StatusCode != 200 || res.Header.Get("Content-Type") != "text/plain; version=0.0.4; charset=utf-8" || !strings.Contains(output, "# HELP polaris_monitor_status") {
		t.Fatal(res.StatusCode, output)
	}
	req, _ := http.NewRequest("POST", s.server.URL+"/api/admin/incidents", strings.NewReader(`{"title":"x","message":"x"}`))
	req.Header.Set("Authorization", "Bearer metrics-read-token-123")
	response, err := s.client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 401 {
		t.Fatal("read token permits writes")
	}
	public := request("POST", "/api/monitors", Object{"name": "public <&>", "type": "http", "target": "https://example.com", "is_public": true}, 201)
	private := request("POST", "/api/monitors", Object{"name": "private-secret", "type": "http", "target": "https://example.com", "is_public": false}, 201)
	pending := request("POST", "/api/monitors", Object{"name": "pending-secret", "type": "push", "is_public": true}, 201)
	for _, m := range []Object{public, private, pending} {
		stored, err := s.app.store.get(t.Context(), "monitor", str(m, "id"))
		if err != nil {
			t.Fatal(err)
		}
		m["num_id"] = stored["num_id"]
	}
	num := integer(public, "num_id")
	badge := "/api/public/badge/monitors/" + fmt.Sprint(num) + ".svg"
	res, _ = s.operationsRaw(t, badge, "", "")
	if res.StatusCode != 404 {
		t.Fatal("unobserved badge", res.StatusCode)
	}
	now := time.Now().Unix()
	if err = s.app.store.put(t.Context(), "live", str(public, "id"), Object{"ts": now, "st": 1, "v": 12}); err != nil {
		t.Fatal(err)
	}
	for _, m := range []Object{private, pending} {
		res, _ = s.operationsRaw(t, "/api/public/badge/monitors/"+fmt.Sprint(integer(m, "num_id"))+".svg", "", "")
		if res.StatusCode != 404 {
			t.Fatal("private/pending badge", res.StatusCode)
		}
	}
	res, output = s.operationsRaw(t, badge+"?label=%3C%26%22%27%3E", "", "")
	if res.StatusCode != 200 || !strings.Contains(output, "&lt;&amp;&quot;&apos;&gt;") {
		t.Fatal(res.StatusCode, output)
	}
	assertOperationsXML(t, output)
	etag := res.Header.Get("ETag")
	res, output = s.operationsRaw(t, badge+"?label=%3C%26%22%27%3E", "", etag)
	if res.StatusCode != 304 || output != "" {
		t.Fatal("conditional SVG")
	}
	for _, raw := range array(operationsFixtures(t)["validation"]) {
		row := object(raw)
		if str(row, "error") == "" {
			continue
		}
		path, method := "/api/admin/incidents", "POST"
		if str(row, "mode") != "create" {
			continue
		}
		result := request(method, path, row["input"], 400)
		if result["error"] != row["error"] {
			t.Fatal(row, result)
		}
	}
	initial := request("POST", "/api/admin/incidents", Object{"title": "Outage <&>", "message": "Investigating <script>", "status": "resolved", "is_public": true, "monitor_ids": []string{str(public, "id"), str(private, "id"), str(pending, "id")}}, 201)
	incident := object(initial["incident"])
	id := str(incident, "id")
	if incident["resolved_at"] == nil || len(array(incident["updates"])) != 1 {
		t.Fatal(incident)
	}
	request("POST", "/api/admin/incidents", Object{"title": "private-incident", "message": "private-secret"}, 201)
	res, output = s.operationsRaw(t, "/api/public/incidents", "", "")
	if res.StatusCode != 200 || strings.Contains(output, str(private, "id")) || strings.Contains(output, str(pending, "id")) || strings.Contains(output, "private-secret") || !strings.Contains(output, str(public, "id")) {
		t.Fatal(output)
	}
	before := res.Header.Get("ETag")
	updated := object(request("POST", "/api/admin/incidents/"+id+"/updates", Object{"status": "monitoring", "message": "Watching & waiting"}, 201)["incident"])
	if updated["resolved_at"] != nil || updated["status"] != "monitoring" || len(array(updated["updates"])) != 2 {
		t.Fatal(updated)
	}
	res, output = s.operationsRaw(t, "/api/public/incidents", "", before)
	if res.StatusCode != 200 || !strings.Contains(output, "Watching & waiting") {
		t.Fatal("stale incidents")
	}
	request("PATCH", "/api/admin/incidents/"+id, Object{"status": "resolved"}, 400)
	request("PATCH", "/api/admin/incidents/"+id, Object{"monitor_ids": []string{"missing"}}, 400)
	request("PATCH", "/api/admin/incidents/"+id, Object{"title": "Renamed", "impact": "critical"}, 200)
	for _, format := range []string{"rss", "atom"} {
		res, output = s.operationsRaw(t, "/api/public/feed."+format, "", "")
		if res.StatusCode != 200 || strings.Contains(output, "private-secret") || !strings.Contains(output, "Watching &amp; waiting") {
			t.Fatal(output)
		}
		assertOperationsXML(t, output)
		etag := res.Header.Get("ETag")
		res, _ = s.operationsRaw(t, "/api/public/feed."+format, "", etag)
		if res.StatusCode != 304 {
			t.Fatal("conditional feed")
		}
	}
	request("PATCH", "/api/admin/incidents/"+id, Object{"is_public": false}, 200)
	for _, path := range []string{"/api/public/incidents", "/api/public/feed.rss", "/api/public/feed.atom"} {
		_, output = s.operationsRaw(t, path, "", "")
		if strings.Contains(output, "Renamed") {
			t.Fatal("visibility cache leak")
		}
	}
	request("DELETE", "/api/admin/incidents/"+id, nil, 200)
	request("GET", "/api/admin/incidents/"+id, nil, 404)
	request("DELETE", "/api/admin/incidents/"+id, nil, 404)
	var count int
	if err = s.app.store.db.QueryRow(s.app.store.query("SELECT COUNT(*) FROM incident_updates WHERE incident_id=?"), id).Scan(&count); err != nil || count != 0 {
		t.Fatal("cascade", count, err)
	}
	atomic := object(request("POST", "/api/admin/incidents", Object{"title": "Atomic", "message": "Initial"}, 201)["incident"])
	if s.app.store.postgres {
		if _, err = s.app.store.db.Exec(`CREATE FUNCTION operations_reject_update() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''fixture rollback''; END'`); err != nil {
			t.Fatal(err)
		}
		if _, err = s.app.store.db.Exec(`CREATE TRIGGER operations_reject_update BEFORE INSERT ON incident_updates FOR EACH ROW EXECUTE FUNCTION operations_reject_update()`); err != nil {
			t.Fatal(err)
		}
	} else {
		if _, err = s.app.store.db.Exec(`CREATE TRIGGER operations_reject_update BEFORE INSERT ON incident_updates BEGIN SELECT RAISE(ABORT,'fixture rollback'); END`); err != nil {
			t.Fatal(err)
		}
	}
	request("POST", "/api/admin/incidents/"+str(atomic, "id")+"/updates", Object{"status": "resolved", "message": "Must roll back"}, 503)
	if s.app.store.postgres {
		_, err = s.app.store.db.Exec(`DROP TRIGGER operations_reject_update ON incident_updates; DROP FUNCTION operations_reject_update()`)
	} else {
		_, err = s.app.store.db.Exec(`DROP TRIGGER operations_reject_update`)
	}
	if err != nil {
		t.Fatal(err)
	}
	unchanged := object(request("GET", "/api/admin/incidents/"+str(atomic, "id"), nil, 200)["incident"])
	if unchanged["status"] != "investigating" || len(array(unchanged["updates"])) != 1 || unchanged["resolved_at"] != nil {
		t.Fatal("timeline not atomic", unchanged)
	}
	request("DELETE", "/api/admin/incidents/"+str(atomic, "id"), nil, 200)
	request("PUT", "/api/admin/settings", Object{"metrics.token": ""}, 200)
	res, _ = s.operationsRaw(t, "/metrics", "Bearer metrics-read-token-123", "")
	if res.StatusCode != 401 {
		t.Fatal("revoked token")
	}
	res, _ = s.operationsRaw(t, "/metrics", "Bearer "+s.config.AdminToken, "")
	if res.StatusCode != 200 {
		t.Fatal("admin without metrics token")
	}
	code, login := s.request(t, "POST", "/api/auth/login", Object{"username": "fixture-owner", "password": "fixture-owner-secret"}, false)
	if strings.Contains(s.config.AdminToken, "operations-") {
		code, login = s.request(t, "POST", "/api/auth/login", Object{"username": "operations-owner", "password": "operations-session-secret"}, false)
	}
	expectStatus(t, code, 200, login)
	res, _ = s.operationsRaw(t, "/metrics", "", "")
	if res.StatusCode != 200 {
		t.Fatal("session metrics")
	}
	testOperationsMetricsFixture(t, s)
}
func testOperationsMetricsFixture(t *testing.T, s *testServer) {
	t.Helper()
	fixture := operationsFixtures(t)
	snapshot := object(fixture["snapshot"])
	now := time.Now().Unix()
	err := s.app.store.mutate(t.Context(), func(tx *transaction) error {
		for _, kind := range []string{"monitor", "agent", "machine", "ai_channel", "ai_model", "ai_live", "day_stat", "live"} {
			rows, err := tx.list(kind)
			if err != nil {
				return err
			}
			for _, row := range rows {
				if err = tx.remove(kind, str(row, "id")); err != nil {
					return err
				}
			}
		}
		for index, raw := range array(snapshot["monitors"]) {
			m := object(raw)
			id := str(m, "id")
			if err := tx.put("monitor", id, Object{"id": id, "num_id": index + 1, "name": m["name"], "type": m["type"], "target": "https://example.com", "active": 1, "is_public": 1, "interval_sec": 60, "timeout_ms": 10000, "options_json": "{}"}); err != nil {
				return err
			}
		}
		if err := tx.put("live", "m1", Object{"id": "m1", "ts": now, "st": 1, "v": 12.5}); err != nil {
			return err
		}
		if err := tx.put("day_stat", "m1-day", Object{"id": "m1-day", "monitor_id": "m1", "d": "2026-11-28", "t": 200, "u": 199, "w": 0}); err != nil {
			return err
		}
		for _, raw := range array(snapshot["agents"]) {
			a := object(raw)
			id := str(a, "id")
			if err := tx.put("agent", id, Object{"id": id, "name": a["name"], "active": 1}); err != nil {
				return err
			}
			live := clone(a)
			live["id"] = id
			live["reported_at"] = now
			live["report_interval_secs"] = 60
			if number(a["online"]) == 0 {
				live["reported_at"] = now - 1000
			}
			if err := tx.put("machine", id, live); err != nil {
				return err
			}
		}
		for _, item := range []struct {
			kind, id string
			row      Object
		}{
			{"ai_channel", "c1", Object{"id": "c1", "name": "Channel", "revision": "rc", "checkRevision": "rc"}},
			{"ai_model", "ai1", Object{"id": "ai1", "name": "Model", "modelId": "model", "channelId": "c1", "enabled": true, "intervalSec": 300, "timeoutMs": 1000, "revision": "rm", "checkRevision": "rm", "request": Object{}}},
			{"ai_live", "ai1", Object{"id": "ai1", "modelId": "ai1", "revision": "rm", "channelRevision": "rc", "checkedAt": now, "outcome": "http_error", "latencyMs": 200, "statusCode": 500, "total": 2, "ok": 1, "recent": []any{}, "day": nil}},
		} {
			if err := tx.put(item.kind, item.id, item.row); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	res, output := s.operationsRaw(t, "/metrics", "Bearer "+s.config.AdminToken, "")
	if res.StatusCode != 200 || output != str(fixture, "prometheus") {
		t.Fatalf("persisted metrics fixture %d\n%s", res.StatusCode, output)
	}
	res, _ = s.operationsRaw(t, "/api/public/badge/status.svg?preview=agent", "", "")
	if res.StatusCode != 404 {
		t.Fatal("wrong page", res.StatusCode)
	}
	if err = s.app.store.put(t.Context(), "live", "m1", Object{"id": "m1", "ts": now - 1000, "st": 1, "v": 12.5}); err != nil {
		t.Fatal(err)
	}
	res, output = s.operationsRaw(t, "/api/public/badge/monitors/1.svg", "", "")
	if res.StatusCode != 200 || !strings.Contains(output, "unknown") {
		t.Fatal("stale badge", res.StatusCode, output)
	}
	res, output = s.operationsRaw(t, "/metrics", "Bearer "+s.config.AdminToken, "")
	if res.StatusCode != 200 || !strings.Contains(output, `polaris_monitor_status{id="m1",name="line\\ \"quoted\"\nnext",type="http"} NaN`) {
		t.Fatal("stale metrics", output)
	}
}
