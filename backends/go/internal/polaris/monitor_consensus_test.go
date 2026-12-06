package polaris

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"
)

func TestMonitorConsensusFixtures(t *testing.T) {
	raw, err := os.ReadFile("../../../../test/monitors/fixtures/monitor-consensus.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixtures Object
	if err = json.Unmarshal(raw, &fixtures); err != nil {
		t.Fatal(err)
	}
	for _, raw := range array(fixtures["consensus"]) {
		fixture := object(raw)
		samples := []Object{}
		for _, sample := range array(fixture["samples"]) {
			samples = append(samples, object(sample))
		}
		if got := probeConsensus(str(fixture, "strategy"), samples); encode(got) != encode(fixture["expected"]) {
			t.Fatalf("%s: %v", str(fixture, "name"), got)
		}
	}
	for _, raw := range array(fixtures["validation"]) {
		fixture := object(raw)
		if got := multiProbeOptionsError(str(fixture, "type"), object(fixture["options"]), str(fixture, "local")); got != str(fixture, "error") {
			t.Fatalf("%s: %s", str(fixture, "name"), got)
		}
	}
}

func TestMonitorConsensusUnavailableNodes(t *testing.T) {
	s := newTestServer(t)
	ctx := context.Background()
	now := time.Now().Unix()
	agents := consensusAgents(t, s, now)
	id := str(agents[0], "id")
	node := Object{"type": "agent", "agent_id": id}
	m := Object{"type": "udp"}
	agent, _ := s.app.store.get(ctx, "agent", id)
	machine, _ := s.app.store.get(ctx, "machine", id)
	cases := []struct {
		name           string
		agent, machine Object
		reason         string
	}{
		{"healthy", clone(agent), clone(machine), ""},
		{"disabled", clone(agent), clone(machine), "agent_disabled"},
		{"probe disabled", clone(agent), clone(machine), "probe_disabled"},
		{"offline", clone(agent), clone(machine), "agent_offline"},
		{"capabilities", clone(agent), clone(machine), "capability_missing"},
	}
	cases[1].agent["active"] = 0
	cases[2].agent["probe_enabled"] = false
	cases[3].machine["reported_at"] = now - 1000
	cases[4].machine["capabilities"] = []string{}
	for _, test := range cases {
		if err := s.app.store.put(ctx, "agent", id, test.agent); err != nil {
			t.Fatal(err)
		}
		if err := s.app.store.put(ctx, "machine", id, test.machine); err != nil {
			t.Fatal(err)
		}
		state, err := s.app.probeNodeState(ctx, m, node, now)
		if err != nil || str(state, "reason") != test.reason {
			t.Fatal(test.name, state, err)
		}
	}
	state, err := s.app.probeNodeState(ctx, m, Object{"type": "agent", "agent_id": uuid()}, now)
	if err != nil || str(state, "reason") != "agent_missing" {
		t.Fatal(state, err)
	}
}

func consensusAgents(t *testing.T, s *testServer, now int64) []Object {
	t.Helper()
	agents := []Object{}
	for i := 0; i < 2; i++ {
		code, agent := s.request(t, "POST", "/api/admin/agents", Object{"name": fmt.Sprintf("internal-%d.corp", i)}, true)
		expectStatus(t, code, 201, agent)
		if err := s.app.store.put(context.Background(), "machine", str(agent, "id"), Object{"reported_at": now, "report_interval_secs": 60, "region": "secret-host,US", "public_ip": "10.0.0.1", "capabilities": []string{"probe_http", "probe_tcp", "probe_udp", "probe_icmp"}}); err != nil {
			t.Fatal(err)
		}
		agents = append(agents, agent)
	}
	return agents
}

func TestMonitorConsensusRuntime(t *testing.T) {
	testMonitorConsensusRuntime(t, newTestServer(t))
}

func testMonitorConsensusRuntime(t *testing.T, s *testServer) {
	ctx := context.Background()
	now := time.Now().Unix() / 60 * 60
	agents := consensusAgents(t, s, now)
	sources := []Object{{"type": "agent", "agent_id": agents[0]["id"]}, {"type": "agent", "agent_id": agents[1]["id"]}}
	id := s.createMonitor(t, "http", "http://target.invalid", Object{"check_sources": sources, "check_consensus": "majority", "alert_fail_threshold": 2, "alert_recovery_threshold": 2})
	m, _ := s.app.store.get(ctx, "monitor", id)
	m["interval_sec"] = 60
	if err := s.app.store.put(ctx, "monitor", id, m); err != nil {
		t.Fatal(err)
	}
	tick := func(at int64) Object {
		t.Helper()
		if _, err := s.app.store.db.Exec(s.app.store.query("DELETE FROM polaris_leases WHERE id=?"), "monitor:"+id); err != nil {
			t.Fatal(err)
		}
		for _, agent := range agents {
			live, _ := s.app.store.get(ctx, "machine", str(agent, "id"))
			live["reported_at"] = at
			if err := s.app.store.put(ctx, "machine", str(agent, "id"), live); err != nil {
				t.Fatal(err)
			}
		}
		if err := s.app.runConsensusRound(ctx, m, at); err != nil {
			t.Fatal(err)
		}
		live, _ := s.app.store.get(ctx, "live", id)
		return live
	}
	complete := func(slot int64, statuses []int) {
		t.Helper()
		for i, status := range statuses {
			run := fmt.Sprintf("%s:%s:%d", id, str(agents[i], "id"), slot)
			job, err := s.app.store.get(ctx, "probe_job", run)
			if err != nil || job == nil {
				t.Fatalf("missing job %s: %v", run, err)
			}
			job["state"], job["status"], job["observed_at"], job["latency_ms"], job["completed_at"] = "completed", status, slot+1, 10+i*10, slot+1
			if err = s.app.store.put(ctx, "probe_job", run, job); err != nil {
				t.Fatal(err)
			}
		}
	}
	if live := tick(now); integer(live, "st") != 4 || integer(live, "fails") != 0 {
		t.Fatal(live)
	}
	jobs, _ := s.app.store.list(ctx, "probe_job")
	if len(jobs) != 2 {
		t.Fatal(jobs)
	}
	for _, agent := range agents {
		code, result := s.request(t, "GET", "/api/public/agent/jobs/"+str(agent, "token"), nil, false)
		expectStatus(t, code, 200, result)
		if len(array(result["jobs"])) != 1 {
			t.Fatal(result)
		}
		job := object(array(result["jobs"])[0])
		opts := object(job["options"])
		if opts["check_sources"] != nil || opts["check_consensus"] != nil {
			t.Fatal(opts)
		}
		code, result = s.request(t, "GET", "/api/admin/agents/"+str(agent, "id")+"/detail", nil, true)
		expectStatus(t, code, 200, result)
		if len(array(result["probe_targets"])) != 1 {
			t.Fatal(result)
		}
	}
	complete(now, []int{0, 1})
	if live := tick(now + 60); integer(live, "st") != 2 || number(live["v"]) != 20 {
		t.Fatal(live)
	}
	complete(now+60, []int{0, 0})
	if live := tick(now + 120); integer(live, "fails") != 1 {
		t.Fatal(live)
	}
	if live := tick(now + 121); integer(live, "fails") != 1 {
		t.Fatal("duplicate round", live)
	}
	complete(now+120, []int{0, 0})
	if live := tick(now + 180); integer(live, "st") != 0 || integer(live, "fails") != 2 || live["v"] != nil {
		t.Fatal(live)
	}
	complete(now+180, []int{1, 1})
	if live := tick(now + 240); integer(live, "st") != 0 || integer(live, "successes") != 1 {
		t.Fatal(live)
	}
	complete(now+240, []int{1, 1})
	if live := tick(now + 300); integer(live, "st") != 1 || number(live["v"]) != 15 {
		t.Fatal(live)
	}
	for _, agent := range agents {
		row, _ := s.app.store.get(ctx, "agent", str(agent, "id"))
		row["probe_enabled"] = false
		if err := s.app.store.put(ctx, "agent", str(agent, "id"), row); err != nil {
			t.Fatal(err)
		}
	}
	if live := tick(now + 360); integer(live, "st") != 4 || integer(live, "fails") != 0 || !strings.Contains(str(live, "msg"), "probe_disabled") {
		t.Fatal(live)
	}
	code, detail := s.request(t, "GET", "/api/monitors/"+id, nil, true)
	expectStatus(t, code, 200, detail)
	if len(array(detail["probe_nodes"])) != 2 {
		t.Fatal(detail)
	}
	code, detail = s.request(t, "GET", "/api/public/status/detail?id="+id, nil, false)
	expectStatus(t, code, 200, detail)
	if len(array(detail["probe_nodes"])) != 2 {
		t.Fatal(detail)
	}
	code, detail = s.request(t, "GET", fmt.Sprintf("/api/public/monitors/%d", integer(m, "num_id")), nil, false)
	expectStatus(t, code, 200, detail)
	for _, secret := range []string{"internal-", "secret-host", "10.0.0.1", str(agents[0], "token"), "lease_token", "options_json"} {
		if strings.Contains(encode(detail["probe_nodes"]), secret) {
			t.Fatalf("public leak %s", secret)
		}
	}
	if len(array(object(array(detail["probe_nodes"])[0])["history"])) != 5 {
		t.Fatal(detail)
	}
}

func TestMonitorConsensusPostgres(t *testing.T) {
	base := os.Getenv("POLARIS_TEST_POSTGRES_URL")
	if base == "" {
		t.Skip("owned PostgreSQL runner required")
	}
	u, err := url.Parse(base)
	if err != nil || u.Hostname() != "127.0.0.1" {
		t.Fatal("owned loopback PostgreSQL required")
	}
	db, err := sql.Open("pgx", base)
	if err != nil {
		t.Fatal(err)
	}
	name := "polaris_consensus_" + strings.ReplaceAll(uuid(), "-", "")
	if _, err = db.Exec("CREATE DATABASE " + name); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = db.Exec("DROP DATABASE " + name + " WITH (FORCE)"); _ = db.Close() })
	u.Path = "/" + name
	config := DefaultConfig()
	config.DataDir = t.TempDir()
	config.DatabaseURL = u.String()
	config.AdminToken = "consensus-fixture"
	config.SetupKey = "consensus-setup"
	s := openTestServer(t, config)
	code, result := s.request(t, "POST", "/api/auth/setup", Object{"credential": config.SetupKey, "username": "owner", "password": "consensus-test-secret"}, false)
	expectStatus(t, code, 200, result)
	testMonitorConsensusRuntime(t, s)
}

func TestMonitorConsensusLocalAndValidation(t *testing.T) {
	s := newTestServer(t)
	ctx := context.Background()
	now := time.Now().Unix() / 60 * 60
	agents := consensusAgents(t, s, now)
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(200) }))
	defer target.Close()
	sources := []Object{{"type": "server"}, {"type": "agent", "agent_id": agents[0]["id"]}}
	id := s.createMonitor(t, "http", target.URL, Object{"check_sources": sources, "check_consensus": "all_down"})
	m, _ := s.app.store.get(ctx, "monitor", id)
	m["interval_sec"] = 60
	if err := s.app.store.put(ctx, "monitor", id, m); err != nil {
		t.Fatal(err)
	}
	if err := s.app.runConsensusRound(ctx, m, now); err != nil {
		t.Fatal(err)
	}
	if _, err := s.app.store.db.Exec(s.app.store.query("DELETE FROM polaris_leases WHERE id=?"), "monitor:"+id); err != nil {
		t.Fatal(err)
	}
	if err := s.app.runConsensusRound(ctx, m, now+60); err != nil {
		t.Fatal(err)
	}
	live, _ := s.app.store.get(ctx, "live", id)
	if integer(live, "st") != 1 {
		t.Fatal(live)
	}
	m["target"] = target.URL + "/changed"
	if err := s.app.store.put(ctx, "monitor", id, m); err != nil {
		t.Fatal(err)
	}
	points, err := s.app.probeNodeSamples(ctx, m, Object{"type": "server"}, now+60)
	if err != nil || len(points) != 0 {
		t.Fatal("stale configuration samples", points, err)
	}
	for _, kind := range []string{"udp", "icmp"} {
		code, result := s.request(t, "POST", "/api/monitors", Object{"name": "invalid local", "type": kind, "target": "example.com:53", "options_json": Object{"check_sources": sources, "check_consensus": "majority"}}, true)
		expectStatus(t, code, 400, result)
		if str(result, "error") != "agent_source_required" {
			t.Fatal(result)
		}
	}
	code, result := s.request(t, "POST", "/api/monitors/"+id+"/check", nil, true)
	expectStatus(t, code, 409, result)
}
