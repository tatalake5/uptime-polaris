package polaris

import (
	"context"
	"encoding/json"
	"os"
	"testing"
	"time"
)

func TestMonitorAlertStateFixtures(t *testing.T) {
	raw, err := os.ReadFile("../../../../test/monitors/fixtures/monitor-alerts.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixtures []Object
	if err = json.Unmarshal(raw, &fixtures); err != nil {
		t.Fatal(err)
	}
	for _, fixture := range fixtures {
		t.Run(str(fixture, "name"), func(t *testing.T) {
			m := Object{"type": fixture["type"], "options_json": encode(fixture["options"])}
			policy := alertPolicy(m, integer(fixture, "defaultRetries"))
			var previous Object
			for i, raw := range array(fixture["steps"]) {
				step := object(raw)
				primary := int(integer(step, "primary"))
				next := settleMonitorReading(primary, primary == 2 || boolean(step["warning"]), previous, policy, step["fresh"] != false)
				for _, key := range []string{"fails", "successes"} {
					if integer(next, key) != integer(step, key) {
						t.Fatalf("step %d %s: got %v, want %v", i, key, next, step)
					}
				}
				notify := integer(next, "st") != 4 && integer(next, "st") != settledMonitorStatus(previous)
				if integer(next, "st") != integer(step, "status") || notify != boolean(step["notify"]) {
					t.Fatalf("step %d: got %v notify=%v, want %v", i, next, notify, step)
				}
				previous = next
			}
		})
	}
}

func TestMonitorAlertAPI(t *testing.T) {
	s := newTestServer(t)
	ctx := context.Background()
	for _, kind := range []string{"http", "push"} {
		id := s.createMonitor(t, kind, "https://example.test", Object{"alert_fail_threshold": 2, "alert_recovery_threshold": 3, "alert_repeat_interval_sec": 60})
		for _, field := range monitorAlertFields {
			minimum, maximum := 1, 10
			if field == "alert_repeat_interval_sec" {
				minimum, maximum = 0, 604800
			}
			for _, value := range []any{nil, true, "2", []any{}, Object{}, minimum - 1, maximum + 1, 1.5} {
				for _, route := range []struct{ method, path string }{{"POST", "/api/monitors"}, {"PUT", "/api/monitors/" + id}, {"POST", "/api/monitors/check"}} {
					input := Object{"name": "alerts", "type": kind, "target": "https://example.test", "options_json": Object{field: value}}
					code, result := s.request(t, route.method, route.path, input, true)
					expectStatus(t, code, 400, result)
					if result["error"] != field+"_invalid" {
						t.Fatalf("%s %v: %v", field, value, result)
					}
				}
			}
			for _, value := range []int{minimum, maximum} {
				code, result := s.request(t, "PUT", "/api/monitors/"+id, Object{"options_json": encode(Object{field: value})}, true)
				expectStatus(t, code, 200, result)
				stored, err := s.app.store.get(ctx, "monitor", id)
				if err != nil || integer(options(stored), field) != int64(value) {
					t.Fatal(stored, err)
				}
			}
		}
		code, result := s.request(t, "PUT", "/api/monitors/"+id, Object{"name": "preserved options"}, true)
		expectStatus(t, code, 200, result)
		stored, _ := s.app.store.get(ctx, "monitor", id)
		if integer(options(stored), "alert_repeat_interval_sec") != 604800 {
			t.Fatal("partial update dropped options", stored)
		}
		code, result = s.request(t, "GET", "/api/monitors", nil, true)
		expectStatus(t, code, 200, result)
		found := false
		for _, row := range array(result["monitors"]) {
			if str(object(row), "id") == id {
				found = str(object(row), "options_json") == str(stored, "options_json")
			}
		}
		if !found {
			t.Fatal("API did not round-trip alert options", result)
		}
		code, result = s.request(t, "PUT", "/api/monitors/"+id, Object{"options_json": Object{}}, true)
		expectStatus(t, code, 200, result)
		stored, _ = s.app.store.get(ctx, "monitor", id)
		if options(stored)["alert_repeat_interval_sec"] != nil {
			t.Fatal("replacing options did not restore defaults", stored)
		}
	}
}

func TestMonitorAlertNotifications(t *testing.T) {
	s := newTestServer(t)
	ctx := context.Background()
	code, channel := s.request(t, "POST", "/api/notifications", Object{"name": "selected", "type": "webhook", "config": Object{"url": "https://alerts.example/notify"}}, true)
	expectStatus(t, code, 201, channel)
	code, result := s.request(t, "POST", "/api/notifications", Object{"name": "other", "type": "webhook", "config": Object{"url": "https://other.example/notify"}}, true)
	expectStatus(t, code, 201, result)
	id := s.createMonitor(t, "http", "https://example.test", Object{"alert_fail_threshold": 2, "alert_recovery_threshold": 2, "alert_repeat_interval_sec": 60, "notificationChannelIds": []string{str(channel, "id")}})
	m, _ := s.app.store.get(ctx, "monitor", id)
	check := func(status, want int, notified, event bool) {
		t.Helper()
		got, err := s.app.persistCheck(ctx, m, CheckResult{Status: status}, Object{}, false)
		if err != nil || integer(got, "status") != int64(want) || got["notified"] != notified || got["event"] != event {
			t.Fatalf("reading %d: got %v %v, want status=%d notified=%v event=%v", status, got, err, want, notified, event)
		}
	}
	age := func() {
		t.Helper()
		live, err := s.app.store.get(ctx, "live", id)
		if err != nil {
			t.Fatal(err)
		}
		live["last_alert_at"] = time.Now().Unix() - 60
		if err = s.app.store.put(ctx, "live", id, live); err != nil {
			t.Fatal(err)
		}
	}
	check(0, 4, false, true)
	check(0, 0, true, true)
	check(0, 0, false, false)
	age()
	check(0, 0, true, false)
	check(0, 0, false, false)
	age()
	code, result = s.request(t, "PUT", "/api/admin/settings", Object{"maintenance.enabled": true}, true)
	expectStatus(t, code, 200, result)
	check(0, 0, false, false)
	code, result = s.request(t, "PUT", "/api/admin/settings", Object{"maintenance.enabled": false}, true)
	expectStatus(t, code, 200, result)
	check(0, 0, true, false)
	check(1, 0, false, false)
	check(0, 0, false, false)
	check(1, 0, false, false)
	check(1, 1, true, true)
	rows, err := s.app.store.list(ctx, "outbox")
	if err != nil || len(rows) != 4 {
		t.Fatalf("outbox: %v %v", rows, err)
	}
	for _, row := range rows {
		if row["channel_id"] != channel["id"] {
			t.Fatal("alert escaped selected channel", row)
		}
	}
	code, result = s.request(t, "PUT", "/api/monitors/"+id, Object{"options_json": Object{"alert_fail_threshold": 1, "alert_repeat_interval_sec": 1, "notificationEnabled": false}}, true)
	expectStatus(t, code, 200, result)
	m, _ = s.app.store.get(ctx, "monitor", id)
	check(0, 0, false, true)
	age()
	check(0, 0, false, false)
}

func TestMonitorAlertPassiveRecoveryObservations(t *testing.T) {
	s := newTestServer(t)
	ctx := context.Background()
	for _, kind := range []string{"push", "agent"} {
		t.Run(kind, func(t *testing.T) {
			input := Object{"name": kind, "type": kind, "options_json": Object{"alert_fail_threshold": 2, "alert_recovery_threshold": 2}}
			if kind == "agent" {
				if err := s.app.store.put(ctx, "agent", "alert-agent", Object{"id": "alert-agent", "active": 1}); err != nil {
					t.Fatal(err)
				}
				input["agent_id"] = "alert-agent"
			}
			code, created := s.request(t, "POST", "/api/monitors", input, true)
			expectStatus(t, code, 201, created)
			id := str(created, "id")
			m, _ := s.app.store.get(ctx, "monitor", id)
			reading := func(primary, want, successes int, observed int64) {
				t.Helper()
				m["_alert_observed_at"] = observed
				result, err := s.app.persistCheck(ctx, m, CheckResult{Status: primary}, Object{}, true)
				live, readErr := s.app.store.get(ctx, "live", id)
				if err != nil || readErr != nil || integer(result, "status") != int64(want) || integer(live, "successes") != int64(successes) {
					t.Fatal(result, live, err, readErr)
				}
			}
			reading(0, 4, 0, 100)
			reading(0, 0, 0, 100)
			reading(1, 0, 1, 101)
			reading(1, 0, 1, 101)
			reading(1, 1, 0, 102)
		})
	}
}
