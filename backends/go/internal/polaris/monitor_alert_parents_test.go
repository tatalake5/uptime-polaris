package polaris

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"testing"
	"time"
)

func monitorAlertParentFixtures(t *testing.T) Object {
	t.Helper()
	raw, err := os.ReadFile("../../../../test/monitors/fixtures/monitor-alert-parents.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixtures Object
	if err = json.Unmarshal(raw, &fixtures); err != nil {
		t.Fatal(err)
	}
	return fixtures
}

func TestMonitorAlertParentFixtures(t *testing.T) {
	fixtures := monitorAlertParentFixtures(t)
	for _, value := range array(fixtures["invalid"]) {
		err := validateMonitorAlertOptions(Object{"alert_parent_monitor_id": value})
		if err == nil || err.Error() != "alert_parent_monitor_id_invalid" {
			t.Fatalf("%v: %v", value, err)
		}
	}
	for _, raw := range array(fixtures["graphs"]) {
		fixture := object(raw)
		t.Run(str(fixture, "name"), func(t *testing.T) {
			s := newTestServer(t)
			ctx := context.Background()
			for id, parent := range object(fixture["parents"]) {
				o := Object{}
				if parent != nil {
					o["alert_parent_monitor_id"] = parent
				}
				if err := s.app.store.put(ctx, "monitor", id, Object{"id": id, "options_json": encode(o)}); err != nil {
					t.Fatal(err)
				}
			}
			err := s.app.store.mutate(ctx, func(tx *transaction) error {
				return validateMonitorAlertParent(tx, str(fixture, "id"), Object{"alert_parent_monitor_id": fixture["parent"]})
			})
			if fixture["error"] == nil {
				if err != nil {
					t.Fatal(err)
				}
			} else if err == nil || err.Error() != fixture["error"] {
				t.Fatalf("got %v, want %v", err, fixture["error"])
			}
		})
	}
}

func TestMonitorAlertParentAPI(t *testing.T) {
	s := newTestServer(t)
	ctx := context.Background()
	parent := s.createMonitor(t, "http", "https://example.test", nil)
	child := s.createMonitor(t, "push", "", Object{"alert_parent_monitor_id": parent, "alert_fail_threshold": 2})
	grandchild := s.createMonitor(t, "push", "", Object{"alert_parent_monitor_id": child})
	for _, kind := range []string{"http", "push"} {
		for _, value := range array(monitorAlertParentFixtures(t)["invalid"]) {
			for _, opts := range []any{Object{"alert_parent_monitor_id": value}, encode(Object{"alert_parent_monitor_id": value})} {
				for _, route := range []struct{ method, path string }{{"POST", "/api/monitors"}, {"PUT", "/api/monitors/" + child}} {
					code, result := s.request(t, route.method, route.path, Object{"name": "parent validation", "type": kind, "target": "https://example.test", "options_json": opts}, true)
					expectStatus(t, code, 400, result)
					if result["error"] != "alert_parent_monitor_id_invalid" {
						t.Fatal(result)
					}
				}
			}
		}
	}
	for _, tc := range []struct{ id, parent, code string }{
		{parent, parent, "alert_parent_monitor_cycle"},
		{parent, child, "alert_parent_monitor_cycle"},
		{parent, grandchild, "alert_parent_monitor_cycle"},
		{parent, "missing-parent", "alert_parent_monitor_not_found"},
	} {
		code, result := s.request(t, "PUT", "/api/monitors/"+tc.id, Object{"options_json": Object{"alert_parent_monitor_id": tc.parent}}, true)
		expectStatus(t, code, 400, result)
		if result["error"] != tc.code {
			t.Fatal(result)
		}
	}
	code, result := s.request(t, "POST", "/api/monitors", Object{"name": "missing", "type": "push", "options_json": Object{"alert_parent_monitor_id": "missing-parent"}}, true)
	expectStatus(t, code, 400, result)
	if result["error"] != "alert_parent_monitor_not_found" {
		t.Fatal(result)
	}
	code, credentials := s.request(t, "POST", "/api/monitors/push-credentials", nil, true)
	expectStatus(t, code, 200, credentials)
	code, result = s.request(t, "POST", "/api/monitors", Object{"name": "self on create", "type": "push", "push_credentials": credentials, "options_json": Object{"alert_parent_monitor_id": credentials["id"]}}, true)
	expectStatus(t, code, 400, result)
	if result["error"] != "alert_parent_monitor_cycle" {
		t.Fatal(result)
	}
	code, result = s.request(t, "PUT", "/api/monitors/"+child, Object{"name": "keep dependency"}, true)
	expectStatus(t, code, 200, result)
	stored, _ := s.app.store.get(ctx, "monitor", child)
	if str(options(stored), "alert_parent_monitor_id") != parent {
		t.Fatal(stored)
	}
	code, result = s.request(t, "DELETE", "/api/monitors/"+parent, nil, true)
	expectStatus(t, code, 200, result)
	stored, _ = s.app.store.get(ctx, "monitor", child)
	if _, present := options(stored)["alert_parent_monitor_id"]; present || integer(options(stored), "alert_fail_threshold") != 2 {
		t.Fatal("child options not preserved", stored)
	}
	stored, _ = s.app.store.get(ctx, "monitor", grandchild)
	if str(options(stored), "alert_parent_monitor_id") != child {
		t.Fatal("grandchild dependency changed", stored)
	}
	code, result = s.request(t, "PUT", "/api/monitors/"+grandchild, Object{"options_json": Object{}}, true)
	expectStatus(t, code, 200, result)
	stored, _ = s.app.store.get(ctx, "monitor", grandchild)
	if _, present := options(stored)["alert_parent_monitor_id"]; present {
		t.Fatal("omission did not clear dependency", stored)
	}
}

func TestMonitorAlertParentSuppression(t *testing.T) {
	for _, status := range []int{0, 2} {
		for _, repeat := range []bool{false, true} {
			t.Run(fmt.Sprintf("status=%d/repeat=%v", status, repeat), func(t *testing.T) {
				s := newTestServer(t)
				ctx := context.Background()
				code, result := s.request(t, "POST", "/api/notifications", Object{"name": "faults", "type": "webhook", "config": Object{"url": "https://alerts.example/notify"}}, true)
				expectStatus(t, code, 201, result)
				parent := s.createMonitor(t, "push", "", nil)
				o := Object{"alert_parent_monitor_id": parent, "alert_fail_threshold": 1}
				if repeat {
					o["alert_repeat_interval_sec"] = 60
				}
				id := s.createMonitor(t, "http", "https://example.test", o)
				m, _ := s.app.store.get(ctx, "monitor", id)
				putLive := func(id string, live Object) {
					t.Helper()
					if err := s.app.store.put(ctx, "live", id, live); err != nil {
						t.Fatal(err)
					}
				}
				putLive(parent, Object{"st": 0})
				oldAlert := time.Now().Unix() - 120
				if repeat {
					putLive(id, Object{"st": status, "last_alert_at": oldAlert})
				}
				check := func(wantNotify bool) Object {
					t.Helper()
					got, err := s.app.persistCheck(ctx, m, CheckResult{Status: status}, Object{}, false)
					if err != nil || got["notified"] != wantNotify || integer(got, "status") != int64(status) {
						t.Fatal(got, err)
					}
					live, err := s.app.store.get(ctx, "live", id)
					if err != nil {
						t.Fatal(err)
					}
					return live
				}
				live := check(false)
				if !boolean(live["alert_pending"]) || repeat && integer(live, "last_alert_at") != oldAlert || !repeat && live["last_alert_at"] != nil {
					t.Fatal("suppression consumed notification state", live)
				}
				check(false)
				var readings int
				if err := s.app.store.db.QueryRow("SELECT COUNT(*) FROM polaris_readings WHERE monitor_id=?", id).Scan(&readings); err != nil || readings != 2 {
					t.Fatal("suppression lost history", readings, err)
				}
				putLive(parent, Object{"st": 1})
				waiting, err := s.app.persistCheck(ctx, m, CheckResult{Status: 4}, Object{}, false)
				pending, _ := s.app.store.get(ctx, "live", id)
				if err != nil || waiting["notified"] != false || !boolean(pending["alert_pending"]) {
					t.Fatal("pending reading lost held fault", waiting, pending, err)
				}
				live = check(true)
				if boolean(live["alert_pending"]) || integer(live, "last_alert_at") < oldAlert+60 {
					t.Fatal("release did not settle notification state", live)
				}
				check(false)
				rows, err := s.app.store.list(ctx, "outbox")
				if err != nil || len(rows) != 1 {
					t.Fatal(rows, err)
				}
			})
		}
	}
}

func TestMonitorAlertParentPendingResolution(t *testing.T) {
	for _, resolution := range []string{"delete", "disable", "child-recovered"} {
		t.Run(resolution, func(t *testing.T) {
			s := newTestServer(t)
			ctx := context.Background()
			code, result := s.request(t, "POST", "/api/notifications", Object{"name": "faults", "type": "webhook", "config": Object{"url": "https://alerts.example/notify"}}, true)
			expectStatus(t, code, 201, result)
			parent := s.createMonitor(t, "push", "", nil)
			id := s.createMonitor(t, "push", "", Object{"alert_parent_monitor_id": parent})
			if err := s.app.store.put(ctx, "live", parent, Object{"st": 0}); err != nil {
				t.Fatal(err)
			}
			m, _ := s.app.store.get(ctx, "monitor", id)
			first, err := s.app.persistCheck(ctx, m, CheckResult{Status: 0}, Object{}, true)
			if err != nil || first["notified"] != false {
				t.Fatal(first, err)
			}
			status := 0
			switch resolution {
			case "delete":
				code, result = s.request(t, "DELETE", "/api/monitors/"+parent, nil, true)
				expectStatus(t, code, 200, result)
			case "disable":
				code, result = s.request(t, "PUT", "/api/monitors/"+parent, Object{"active": false}, true)
				expectStatus(t, code, 200, result)
			case "child-recovered":
				status = 1
			}
			m, _ = s.app.store.get(ctx, "monitor", id)
			last, err := s.app.persistCheck(ctx, m, CheckResult{Status: status}, Object{}, true)
			live, _ := s.app.store.get(ctx, "live", id)
			if err != nil || last["notified"] != (status == 0) || boolean(live["alert_pending"]) {
				t.Fatal(last, live, err)
			}
		})
	}
}

func TestMonitorAlertParentTraversal(t *testing.T) {
	s := newTestServer(t)
	ctx := context.Background()
	put := func(kind, id string, row Object) {
		t.Helper()
		if err := s.app.store.put(ctx, kind, id, row); err != nil {
			t.Fatal(err)
		}
	}
	child := Object{"id": "child", "options_json": encode(Object{"alert_parent_monitor_id": "parent"})}
	parent := Object{"id": "parent", "active": 1, "options_json": "{}"}
	put("monitor", "parent", parent)
	check := func(want bool) {
		t.Helper()
		err := s.app.store.mutate(ctx, func(tx *transaction) error {
			got, err := monitorParentSuppressesAlerts(tx, child)
			if err != nil || got != want {
				t.Fatalf("got %v %v, want %v", got, err, want)
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	check(false)
	for _, status := range []int{1, 2, 4} {
		put("live", "parent", Object{"st": status, "settled_st": 0})
		check(false)
	}
	put("live", "parent", Object{"st": 0})
	check(true)
	parent["active"] = 0
	put("monitor", "parent", parent)
	check(false)
	parent["options_json"] = encode(Object{"alert_parent_monitor_id": "grandparent"})
	put("monitor", "parent", parent)
	put("monitor", "grandparent", Object{"id": "grandparent", "active": 1, "options_json": "{}"})
	put("live", "grandparent", Object{"st": 0})
	check(true)
	parent["options_json"] = encode(Object{"alert_parent_monitor_id": "child"})
	put("monitor", "parent", parent)
	check(false)
	child["options_json"] = encode(Object{"alert_parent_monitor_id": "missing"})
	check(false)
	child["options_json"] = encode(Object{"alert_parent_monitor_id": "depth-1"})
	for depth := 1; depth <= monitorAlertParentMaxDepth+1; depth++ {
		id := fmt.Sprintf("depth-%d", depth)
		put("monitor", id, Object{"id": id, "active": 1, "options_json": encode(Object{"alert_parent_monitor_id": fmt.Sprintf("depth-%d", depth+1)})})
	}
	put("live", fmt.Sprintf("depth-%d", monitorAlertParentMaxDepth+1), Object{"st": 0})
	check(false)
	put("live", fmt.Sprintf("depth-%d", monitorAlertParentMaxDepth), Object{"st": 0})
	check(true)
}
