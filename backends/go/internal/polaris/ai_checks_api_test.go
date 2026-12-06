package polaris

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestAIRuntimeChecksAPI(t *testing.T) {
	s := newTestServer(t)
	runAIChecksAPI(t, s)
}
func runAIChecksAPI(t *testing.T, s *testServer) {
	t.Helper()
	ctx := context.Background()
	fixture := aiChecksFixture(t)
	if err := s.app.store.mutate(ctx, func(tx *transaction) error {
		cfg := defaultPresentation()
		cfg["aiEnabled"] = true
		return tx.put("config", "presentation", Object{"config": cfg, "revision": uuid()})
	}); err != nil {
		t.Fatal(err)
	}
	req := func(method, path string, input any, want int) Object {
		code, result := s.request(t, method, path, input, true)
		expectStatus(t, code, want, result)
		raw := encode(result)
		for _, secret := range []string{"fixture-check-api-key", "private-upstream", "private-check-header"} {
			if strings.Contains(raw, secret) {
				t.Fatal("secret in result")
			}
		}
		if strings.Contains(path, "/public/") {
			for _, field := range []string{"PricePerMillion", "costEstimate", "monthlyCostUsd", "jsonSchema", "parameters", "prompt", "baseUrl", "headers", "apiKey"} {
				if strings.Contains(raw, field) {
					t.Fatal("private field", field)
				}
			}
		}
		return result
	}
	channels := map[string]Object{}
	for _, protocol := range []string{"openai", "openai_responses", "anthropic", "gemini"} {
		channels[protocol] = object(req("POST", "/api/admin/ai/channels", Object{"name": "Checks " + protocol, "protocol": protocol, "baseUrl": "https://provider.example/v1", "apiKey": "fixture-check-api-key", "headers": Object{"x-check": "private-check-header"}}, 201)["channel"])
	}
	for _, raw := range array(fixture["validation"]) {
		row := object(raw)
		result := req("POST", "/api/admin/ai/models", Object{"channelId": channels[str(row, "protocol")]["id"], "name": row["name"], "modelId": row["name"], "request": row["request"]}, 400)
		if result["error"] != row["error"] {
			t.Fatal(result, row)
		}
	}
	for _, protocol := range []string{"openai", "openai_responses", "anthropic", "gemini"} {
		t.Run(protocol, func(t *testing.T) {
			channel := channels[protocol]
			var sample Object
			for _, raw := range array(fixture["streams"]) {
				row := object(raw)
				if row["name"] == protocol+"-chat-complete" {
					sample = row
					break
				}
			}
			model := object(req("POST", "/api/admin/ai/models", Object{"name": "Stream", "modelId": "stream", "channelId": channel["id"], "isPublic": true, "request": sample["request"], "inputPricePerMillion": 2, "outputPricePerMillion": 4}, 201)["model"])
			path := "/api/admin/ai/models/" + str(model, "id")
			if object(model["costEstimate"])["basis"] != "estimated" || object(model["live"])["stream"] != true {
				t.Fatal(model)
			}
			s.app.aiClient = &http.Client{Transport: aiRoundTrip(func(r *http.Request) (*http.Response, error) {
				reader, writer := io.Pipe()
				go func() {
					defer writer.Close()
					for _, raw := range array(sample["events"]) {
						event := object(raw)
						time.Sleep(2 * time.Millisecond)
						data, ok := event["data"].(string)
						if !ok {
							data = encode(event["data"])
						}
						if _, err := io.WriteString(writer, "event: "+str(event, "event")+"\ndata: "+data+"\n\n"); err != nil {
							return
						}
					}
				}()
				return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: reader}, nil
			})}
			manual := object(req("POST", path+"/check", Object{"revision": model["revision"], "channelRevision": channel["revision"], "confirmPaid": true}, 200)["result"])
			if manual["outcome"] != "ok" || manual["ttftMs"] == nil || number(manual["tps"]) <= 0 || integer(manual, "inputTokens") != 12 || integer(manual, "outputTokens") != 8 {
				t.Fatal(manual)
			}
			s.app.aiCycle(ctx, true)
			model = object(req("GET", path, nil, 200)["model"])
			live := object(model["live"])
			recent := array(model["recent"])
			if live["outcome"] != "ok" || number(live["tps"]) <= 0 || len(recent) != 1 || integer(object(recent[0]), "outputTokens") != 8 || object(model["costEstimate"])["basis"] != "measured" {
				t.Fatal(model)
			}
			history := req("GET", path+"/history", nil, 200)
			points := array(history["points"])
			if len(points) != 1 || object(points[0])["ttftMs"] != live["ttftMs"] || object(points[0])["tps"] != live["tps"] || object(points[0])["stream"] != true {
				t.Fatal(history)
			}
			req("GET", "/api/public/ai/models/"+str(model, "id"), nil, 200)
			req("GET", "/api/public/ai/models/"+str(model, "id")+"/history", nil, 200)
			revision := live["revision"]
			model["inputPricePerMillion"] = 3
			model = object(req("PUT", path, model, 200)["model"])
			if object(model["live"])["revision"] != revision || integer(object(model["costEstimate"]), "inputSampleCount") != 1 {
				t.Fatal(model)
			}
			delete(model, "inputPricePerMillion")
			delete(model, "outputPricePerMillion")
			model = object(req("PUT", path, model, 200)["model"])
			if number(model["inputPricePerMillion"]) != 3 || number(model["outputPricePerMillion"]) != 4 {
				t.Fatal(model)
			}
			model["inputPricePerMillion"] = nil
			model = object(req("PUT", path, model, 200)["model"])
			if object(model["costEstimate"])["monthlyCostUsd"] != nil {
				t.Fatal(model)
			}
			object(model["request"])["stream"] = false
			model = object(req("PUT", path, model, 200)["model"])
			if object(model["live"])["revision"] == revision || len(array(model["recent"])) != 0 || object(model["live"])["ttftMs"] != nil {
				t.Fatal(model)
			}
			kinds := []string{"tool_calling", "json_schema"}
			if protocol == "openai" || protocol == "gemini" {
				kinds = append(kinds, "embeddings")
			}
			for _, kind := range kinds {
				var response Object
				for _, raw := range array(fixture["responses"]) {
					row := object(raw)
					if row["protocol"] == protocol && aiCheckType(object(row["request"])) == kind && row["outcome"] == "ok" {
						response = row
						break
					}
				}
				model["request"] = response["request"]
				model = object(req("PUT", path, model, 200)["model"])
				s.app.aiClient = &http.Client{Transport: aiRoundTrip(func(*http.Request) (*http.Response, error) {
					return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(encode(response["body"])))}, nil
				})}
				checked := object(req("POST", path+"/check", Object{"revision": model["revision"], "channelRevision": channel["revision"], "confirmPaid": true}, 200)["result"])
				if checked["outcome"] != "ok" {
					t.Fatal(checked)
				}
			}
			if protocol == "openai" || protocol == "gemini" {
				change := clone(channel)
				change["protocol"] = "anthropic"
				if req("PUT", "/api/admin/ai/channels/"+str(channel, "id"), change, 400)["error"] != "unsupported_ai_check" {
					t.Fatal("channel protocol validation")
				}
				change = clone(model)
				change["channelId"] = channels["anthropic"]["id"]
				if req("PUT", path, change, 400)["error"] != "unsupported_ai_check" {
					t.Fatal("model channel validation")
				}
			}
			stored, err := s.app.store.get(ctx, "ai_model", str(model, "id"))
			if err != nil || encode(stored["request"]) != encode(model["request"]) || stored["outputPricePerMillion"] != model["outputPricePerMillion"] {
				t.Fatal("persisted config", err)
			}
			req("DELETE", path, Object{"revision": model["revision"]}, 200)
		})
	}
	for _, channel := range channels {
		req("DELETE", "/api/admin/ai/channels/"+str(channel, "id"), Object{"revision": channel["revision"]}, 200)
	}
}
