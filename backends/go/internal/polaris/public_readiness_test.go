package polaris

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestPublicExternalReadinessAndAgentPause(t *testing.T) {
	s := newTestServer(t)
	ctx := context.Background()
	request := func(method, path string, input any, code int, admin bool) Object {
		t.Helper()
		status, result := s.request(t, method, path, input, admin)
		expectStatus(t, status, code, result)
		return result
	}
	state := request("GET", "/api/admin/presentation", nil, 200, true)
	cfg := object(state["config"])
	cfg["agentEnabled"] = true
	request("PUT", "/api/admin/presentation", Object{"revision": state["revision"], "config": cfg}, 200, true)
	agent := request("POST", "/api/admin/agents", Object{"name": "Readiness host", "is_public": true}, 201, true)
	id := str(agent, "id")
	themeValues := func(kind, id string) Object {
		return s.app.themeValues(ctx, Object{"options": []any{Object{"key": "linked", "type": kind}}}, Object{"themeOptions": Object{"linked": id}})
	}
	host := request("POST", "/api/monitors", Object{"name": "Host", "type": "agent", "agent_id": id}, 201, true)
	push := request("POST", "/api/monitors", Object{"name": "Push", "type": "push"}, 201, true)
	if themeValues("agent", id)["linked"] != nil || themeValues("monitor", str(host, "id"))["linked"] != nil || themeValues("monitor", str(push, "id"))["linked"] != nil {
		t.Fatal("theme settings exposed an unready resource")
	}
	request("POST", "/api/monitors", Object{"name": "HTTP", "type": "http", "target": "https://active.example"}, 201, true)
	monitor, err := s.app.store.get(ctx, "monitor", str(host, "id"))
	if err != nil {
		t.Fatal(err)
	}
	hostURL := fmt.Sprintf("/api/public/agent/detail/%d", integer(monitor, "num_id"))
	for _, created := range []Object{host, push} {
		m, err := s.app.store.get(ctx, "monitor", str(created, "id"))
		if err != nil {
			t.Fatal(err)
		}
		request("GET", fmt.Sprintf("/api/public/monitors/%d", integer(m, "num_id")), nil, 404, false)
	}
	request("GET", hostURL, nil, 404, false)
	request("GET", "/api/public/servers/"+id+"?preview=agent", nil, 404, true)
	if len(array(request("GET", "/api/public/servers?preview=agent", nil, 200, true)["servers"])) != 0 {
		t.Fatal("unreported machine exposed")
	}
	if len(array(request("GET", "/api/public/status", nil, 200, false)["monitors"])) != 1 {
		t.Fatal("unready monitors exposed")
	}
	if err = s.app.passiveCheck(ctx, monitor); err != nil {
		t.Fatal(err)
	}
	p, _ := s.app.store.get(ctx, "monitor", str(push, "id"))
	if err = s.app.passiveCheck(ctx, p); err != nil {
		t.Fatal(err)
	}
	points, err := s.app.readings(ctx, str(push, "id"), 0, 10)
	if err != nil || len(points) != 0 {
		t.Fatal("unreported push recorded a failure", points, err)
	}
	for _, value := range array(request("GET", "/api/overview", nil, 200, true)["monitors"]) {
		row := object(value)
		if str(row, "type") != "http" && integer(row, "st") != 4 {
			t.Fatal("unready monitor is not pending", row)
		}
	}
	params := reportParams(time.Now().Unix())
	request("POST", "/api/public/agent/push/"+str(agent, "token"), Object{"method": "report", "params": params}, 200, false)
	request("GET", hostURL, nil, 200, false)
	if themeValues("agent", id)["linked"] != id || themeValues("monitor", str(host, "id"))["linked"] != host["id"] {
		t.Fatal("theme settings hid a ready resource")
	}
	request("GET", "/api/public/servers/"+id+"?preview=agent", nil, 200, true)
	req, _ := http.NewRequest("POST", s.server.URL+"/api/public/push/"+str(push, "id"), strings.NewReader(`{"status":1}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+str(push, "push_token"))
	resp, err := s.client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != 200 {
		t.Fatal(resp.StatusCode)
	}
	if len(array(request("GET", "/api/public/status", nil, 200, false)["monitors"])) != 3 {
		t.Fatal("ready monitors hidden")
	}
	request("POST", "/api/admin/agents/"+id+"/active", Object{"active": false, "pause_monitors": "yes"}, 400, true)
	request("POST", "/api/monitors", Object{"name": "Second host", "type": "agent", "agent_id": id}, 201, true)
	if integer(request("GET", "/api/admin/agents/"+id+"/detail", nil, 200, true), "active_host_monitor_count") != 2 {
		t.Fatal("host count")
	}
	result := request("POST", "/api/admin/agents/"+id+"/active", Object{"active": false, "pause_monitors": true}, 200, true)
	if integer(result, "paused_monitors") != 2 {
		t.Fatal(result)
	}
	request("GET", hostURL, nil, 404, false)
	for _, v := range array(request("GET", "/api/public/status", nil, 200, false)["monitors"]) {
		if str(object(v), "type") == "agent" {
			t.Fatal("paused host exposed")
		}
	}
	result = request("POST", "/api/admin/agents/"+id+"/active", Object{"active": false, "pause_monitors": true}, 200, true)
	if integer(result, "paused_monitors") != 0 {
		t.Fatal(result)
	}
	request("POST", "/api/admin/agents/"+id+"/active", Object{"active": true}, 200, true)
	monitor, _ = s.app.store.get(ctx, "monitor", str(host, "id"))
	if boolean(monitor["active"]) {
		t.Fatal("resume must not resume monitors")
	}
	monitor["active"] = 1
	if err = s.app.store.put(ctx, "monitor", str(host, "id"), monitor); err != nil {
		t.Fatal(err)
	}
	request("POST", "/api/admin/agents/"+id+"/active", Object{"active": false}, 200, true)
	monitor, _ = s.app.store.get(ctx, "monitor", str(host, "id"))
	if !boolean(monitor["active"]) {
		t.Fatal("default must preserve monitors")
	}
}
