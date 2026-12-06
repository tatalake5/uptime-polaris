package polaris

import (
	"context"
	"encoding/json"
	"io"
	"math"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
)

func aiChecksFixture(t *testing.T) Object {
	t.Helper()
	raw, err := os.ReadFile("../../../../test/ai/fixtures/checks.json")
	if err != nil {
		t.Fatal(err)
	}
	var result Object
	if json.Unmarshal(raw, &result) != nil {
		t.Fatal("fixture JSON")
	}
	return result
}
func TestAICheckContract(t *testing.T) {
	fixture := aiChecksFixture(t)
	page := clone(Object{"models": []Object{{"name": "models/embedding", "supportedGenerationMethods": []string{"embedContent"}}}})
	models, _, ok := parseAIModelPage("gemini", page)
	if !ok || len(models) != 1 || models[0]["id"] != "embedding" {
		t.Fatal(models)
	}
	for _, raw := range array(fixture["validation"]) {
		row := object(raw)
		t.Run(str(row, "name"), func(t *testing.T) {
			err := aiCheckError(object(row["request"]), str(row, "protocol"))
			if err == nil || err.Error() != str(row, "error") {
				t.Fatal(err, row["error"])
			}
		})
	}
	for _, raw := range array(fixture["responses"]) {
		row := object(raw)
		t.Run(str(row, "name"), func(t *testing.T) {
			if outcome := aiCheckResponse(200, object(row["body"]), str(row, "protocol"), object(row["request"])); outcome != row["outcome"] {
				t.Fatal(outcome, row["outcome"])
			}
		})
	}
	for _, raw := range array(fixture["streams"]) {
		row := object(raw)
		t.Run(str(row, "name"), func(t *testing.T) {
			stream := newAIStream(str(row, "protocol"), object(row["request"]))
			for _, event := range array(row["events"]) {
				e := object(event)
				data, ok := e["data"].(string)
				if !ok {
					data = encode(e["data"])
				}
				stream.event(str(e, "event"), data, number(e["ms"]))
			}
			result := stream.result()
			if result.Outcome != row["outcome"] {
				t.Fatal(result.Outcome, row["outcome"])
			}
			perf := result.performance()
			for _, key := range []string{"ttftMs", "tps", "inputTokens", "outputTokens"} {
				if expected, present := row[key]; present && perf[key] != expected {
					t.Fatal(key, perf[key], expected)
				}
			}
		})
	}
	for _, raw := range array(fixture["costs"]) {
		row := object(raw)
		t.Run(str(row, "name"), func(t *testing.T) {
			result := aiCostEstimate(object(row["model"]), array(row["recent"]))
			for key, want := range object(row["expected"]) {
				if n, ok := want.(float64); ok {
					if math.Abs(number(result[key])-n) > 1e-10 {
						t.Fatal(key, result[key], want)
					}
				} else if result[key] != want {
					t.Fatal(key, result[key], want)
				}
			}
		})
	}
	for _, value := range []any{-1, 1000001, math.Inf(1), math.NaN(), "1", true, Object{}} {
		_, err := aiModelInput(Object{"channelId": "c", "modelId": "m", "name": "m", "inputPricePerMillion": value}, true)
		if err == nil || err.Error() != "invalid_ai_pricing" {
			t.Fatal(value, err)
		}
	}
}

type aiByteReader struct{ source io.Reader }

func (r aiByteReader) Read(b []byte) (int, error) { return r.source.Read(b[:1]) }
func TestAIProbeChecks(t *testing.T) {
	fixture := aiChecksFixture(t)
	for _, raw := range array(fixture["responses"]) {
		row := object(raw)
		t.Run(str(row, "name"), func(t *testing.T) {
			config := aiProbeConfig{Protocol: str(row, "protocol"), BaseURL: "https://provider.example/v1", APIKey: "fixture-key", Model: "model", TimeoutMS: 1000, Request: object(row["request"])}
			client := &http.Client{Transport: aiRoundTrip(func(r *http.Request) (*http.Response, error) {
				var payload Object
				if json.NewDecoder(r.Body).Decode(&payload) != nil {
					t.Fatal("payload")
				}
				kind := aiCheckType(config.Request)
				if kind == "embeddings" && !strings.HasSuffix(r.URL.Path, "embeddings") && !strings.HasSuffix(r.URL.Path, ":embedContent") {
					t.Fatal(r.URL)
				}
				if kind == "tool_calling" && payload["tools"] == nil {
					t.Fatal(payload)
				}
				if kind == "json_schema" && payload["response_format"] == nil && payload["text"] == nil && payload["output_config"] == nil && object(payload["generationConfig"])["responseJsonSchema"] == nil {
					t.Fatal(payload)
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(encode(row["body"])))}, nil
			})}
			result := probeAIModel(context.Background(), config, client)
			if result.Outcome != row["outcome"] || result.InputTokens == nil || *result.InputTokens != 12 {
				t.Fatal(result)
			}
			if result.TTFTMS != nil || result.TPS != nil {
				t.Fatal(result)
			}
		})
	}
	for _, raw := range array(fixture["streams"]) {
		row := object(raw)
		t.Run(str(row, "name"), func(t *testing.T) {
			var data strings.Builder
			for _, raw := range array(row["events"]) {
				e := object(raw)
				value, ok := e["data"].(string)
				if !ok {
					value = encode(e["data"])
				}
				data.WriteString(": heartbeat\r\nevent: " + str(e, "event") + "\r\ndata: " + value + "\r\n\r\n")
			}
			config := aiProbeConfig{Protocol: str(row, "protocol"), BaseURL: "https://provider.example/v1", APIKey: "fixture-key", Model: "model", TimeoutMS: 1000, Request: object(row["request"])}
			client := &http.Client{Transport: aiRoundTrip(func(r *http.Request) (*http.Response, error) {
				var payload Object
				_ = json.NewDecoder(r.Body).Decode(&payload)
				if config.Protocol == "gemini" {
					if r.URL.Query().Get("alt") != "sse" || !strings.HasSuffix(r.URL.Path, ":streamGenerateContent") {
						t.Fatal(r.URL)
					}
				} else if payload["stream"] != true {
					t.Fatal(payload)
				}
				return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream; charset=utf-8"}}, Body: io.NopCloser(aiByteReader{strings.NewReader(data.String())})}, nil
			})}
			result := probeAIModel(context.Background(), config, client)
			if result.Outcome != row["outcome"] {
				t.Fatal(result, row["outcome"])
			}
		})
	}
	for _, data := range []string{"", "data: [DONE]\n\n", "data: {broken}\n\n", "data: {\"choices\":[{\"delta\":{\"content\":\"OK\"}}]}\n\n", "data: " + strings.Repeat("x", 2*1024*1024)} {
		if got := readAIStream(strings.NewReader(data), "openai", defaultAIRequest(), time.Now()); got.Outcome != "stream_interrupted" {
			t.Fatal(got)
		}
	}
	if got := readAIStream(aiBrokenReader{}, "openai", defaultAIRequest(), time.Now()); got.Outcome != "stream_interrupted" {
		t.Fatal(got)
	}
	request := defaultAIRequest()
	request["stream"] = true
	client := &http.Client{Transport: aiRoundTrip(func(r *http.Request) (*http.Response, error) {
		reader, writer := io.Pipe()
		go func() {
			_, _ = io.WriteString(writer, "data: {\"choices\":[{\"delta\":{\"content\":\"OK\"}}]}\n\n")
			<-r.Context().Done()
			writer.CloseWithError(r.Context().Err())
		}()
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: reader}, nil
	})}
	result := probeAIModel(context.Background(), aiProbeConfig{Protocol: "openai", BaseURL: "https://provider.example/v1", APIKey: "fixture-key", Model: "model", TimeoutMS: 15, Request: request}, client)
	if result.Outcome != "stream_interrupted" || result.TTFTMS == nil || result.TPS != nil {
		t.Fatal(result)
	}
}

func TestAIPricingMigration(t *testing.T) {
	s := newTestServer(t)
	ctx := context.Background()
	model := Object{"id": "migration-model", "channelId": "retained-channel", "name": "Retained", "modelId": "retained", "revision": "model-v1", "checkRevision": "check-v1", "request": defaultAIRequest()}
	if err := s.app.store.put(ctx, "ai_model", "migration-model", model); err != nil {
		t.Fatal(err)
	}
	if err := s.app.store.upgradeAIPricing(ctx); err != nil {
		t.Fatal(err)
	}
	row, err := s.app.store.get(ctx, "ai_model", "migration-model")
	if err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"inputPricePerMillion", "outputPricePerMillion"} {
		if value, present := row[key]; !present || value != nil {
			t.Fatal(row)
		}
	}
	delete(row, "inputPricePerMillion")
	delete(row, "outputPricePerMillion")
	if encode(row) != encode(model) {
		t.Fatal("migration changed existing config", row)
	}
	model["inputPricePerMillion"] = 1.25
	model["outputPricePerMillion"] = 4.5
	model["request"] = Object{"prompt": "OK", "expectedText": "", "maxOutputTokens": 32, "stream": true, "checkType": "chat"}
	if err := s.app.store.put(ctx, "ai_model", "migration-model", model); err != nil {
		t.Fatal(err)
	}
	second := openTestServer(t, s.config)
	row, err = second.app.store.get(ctx, "ai_model", "migration-model")
	if err != nil || encode(row) != encode(model) {
		t.Fatal("restart changed AI config", row, err)
	}
}
