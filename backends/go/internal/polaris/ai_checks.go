package polaris

import (
	"encoding/json"
	"math"
	"reflect"
	"regexp"
	"strings"
	"unicode/utf8"
)

var aiToolName = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_-]{0,63}$`)

func aiCheckType(request Object) string {
	if v := str(request, "checkType"); v != "" {
		return v
	}
	return "chat"
}

func aiStrictNumber(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, !math.IsNaN(n) && !math.IsInf(n, 0)
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	case json.Number:
		x, err := n.Float64()
		return x, err == nil && !math.IsNaN(x) && !math.IsInf(x, 0)
	}
	return 0, false
}

func validAISchema(value any, depth int) bool {
	s := object(value)
	if s == nil || depth > 8 || depth == 0 && len(encode(s)) > 16384 || !knownFields(s, []string{"type", "properties", "required", "additionalProperties", "items", "enum", "title", "description"}) || !contains([]string{"object", "array", "string", "number", "integer", "boolean", "null"}, str(s, "type")) {
		return false
	}
	for _, key := range []string{"title", "description"} {
		if v, present := s[key]; present {
			text, ok := v.(string)
			if !ok || utf8.RuneCountInString(text) > 1000 {
				return false
			}
		}
	}
	if s["type"] == "object" {
		props := object(s["properties"])
		if props == nil || len(props) > 64 {
			return false
		}
		for key, child := range props {
			if key == "" || utf8.RuneCountInString(key) > 100 || !validAISchema(child, depth+1) {
				return false
			}
		}
		if v, present := s["required"]; present {
			if reflect.TypeOf(v) == nil || reflect.TypeOf(v).Kind() != reflect.Slice {
				return false
			}
			seen := map[string]bool{}
			for _, raw := range array(v) {
				key, ok := raw.(string)
				_, exists := props[key]
				if !ok || !exists || seen[key] {
					return false
				}
				seen[key] = true
			}
		}
		if v, present := s["additionalProperties"]; present {
			if _, ok := v.(bool); !ok {
				return false
			}
		}
	} else {
		for _, key := range []string{"properties", "required", "additionalProperties"} {
			if _, present := s[key]; present {
				return false
			}
		}
	}
	if s["type"] == "array" {
		if !validAISchema(s["items"], depth+1) {
			return false
		}
	} else if _, present := s["items"]; present {
		return false
	}
	if v, present := s["enum"]; present {
		items := array(v)
		if len(items) == 0 || len(items) > 64 {
			return false
		}
		for _, item := range items {
			if object(item) != nil || item != nil && reflect.TypeOf(item).Kind() == reflect.Slice || !matchesAISchema(item, Object{"type": s["type"]}) {
				return false
			}
		}
	}
	return true
}

func matchesAISchema(value any, schema Object) bool {
	if enums, present := schema["enum"]; present {
		found := false
		for _, item := range array(enums) {
			if encode(item) == encode(value) {
				found = true
			}
		}
		if !found {
			return false
		}
	}
	switch str(schema, "type") {
	case "object":
		obj := object(value)
		if obj == nil {
			return false
		}
		props := object(schema["properties"])
		for _, raw := range array(schema["required"]) {
			if _, present := obj[raw.(string)]; !present {
				return false
			}
		}
		for key, child := range obj {
			if s, present := props[key]; present {
				if !matchesAISchema(child, object(s)) {
					return false
				}
			} else if schema["additionalProperties"] == false {
				return false
			}
		}
		return true
	case "array":
		if value == nil || reflect.TypeOf(value).Kind() != reflect.Slice {
			return false
		}
		for _, child := range array(value) {
			if !matchesAISchema(child, object(schema["items"])) {
				return false
			}
		}
		return true
	case "number", "integer":
		n, ok := aiStrictNumber(value)
		return ok && (schema["type"] == "number" || math.Trunc(n) == n && math.Abs(n) <= 9007199254740991)
	case "null":
		return value == nil
	case "boolean":
		_, ok := value.(bool)
		return ok
	case "string":
		_, ok := value.(string)
		return ok
	}
	return false
}

func aiCheckError(r Object, protocol string) error {
	kind := aiCheckType(r)
	if v, present := r["checkType"]; present {
		if v == nil || !contains([]string{"chat", "embeddings", "tool_calling", "json_schema"}, str(r, "checkType")) {
			return failure("invalid_ai_check_type", 400)
		}
	}
	if v, present := r["stream"]; present {
		if _, ok := v.(bool); !ok {
			return failure("invalid_ai_stream", 400)
		}
	}
	if v, present := r["embeddings"]; present {
		e := object(v)
		if e == nil || !knownFields(e, []string{"dimensions"}) {
			return failure("invalid_ai_embeddings", 400)
		}
		if d, present := e["dimensions"]; present {
			n, ok := aiStrictNumber(d)
			if !ok || math.Trunc(n) != n || n < 1 || n > 65536 {
				return failure("invalid_ai_embeddings", 400)
			}
		}
	}
	if v, present := r["tool"]; present {
		tool := object(v)
		if tool == nil || !knownFields(tool, []string{"name", "description", "parameters"}) || !aiToolName.MatchString(str(tool, "name")) || !validAISchema(tool["parameters"], 0) || object(tool["parameters"])["type"] != "object" {
			return failure("invalid_ai_tool", 400)
		}
		if d, present := tool["description"]; present {
			text, ok := d.(string)
			if !ok || utf8.RuneCountInString(text) > 1000 {
				return failure("invalid_ai_tool", 400)
			}
		}
	}
	if v, present := r["jsonSchema"]; present {
		if !validAISchema(v, 0) || object(v)["type"] != "object" {
			return failure("invalid_ai_json_schema", 400)
		}
	}
	if kind == "tool_calling" && r["tool"] == nil {
		return failure("invalid_ai_tool", 400)
	}
	if kind == "json_schema" && r["jsonSchema"] == nil {
		return failure("invalid_ai_json_schema", 400)
	}
	if kind != "embeddings" && r["embeddings"] != nil || kind != "tool_calling" && r["tool"] != nil || kind != "json_schema" && r["jsonSchema"] != nil || kind == "embeddings" && (r["stream"] == true || str(r, "expectedText") != "") || kind == "tool_calling" && str(r, "expectedText") != "" {
		return failure("invalid_ai_check_combination", 400)
	}
	if kind == "embeddings" && protocol != "" && protocol != "openai" && protocol != "gemini" {
		return failure("unsupported_ai_check", 400)
	}
	if kind != "chat" && len(object(r["body"])) > 0 {
		return failure("invalid_ai_check_combination", 400)
	}
	return nil
}

func aiTokenCount(v any) *float64 {
	n, ok := aiStrictNumber(v)
	if !ok || n < 0 || n > 9007199254740991 || math.Trunc(n) != n {
		return nil
	}
	return &n
}
func aiUsage(body Object, protocol string) (*float64, *float64) {
	usage := object(body["usage"])
	in, out := "input_tokens", "output_tokens"
	if protocol == "openai" {
		in, out = "prompt_tokens", "completion_tokens"
	}
	if protocol == "gemini" {
		usage = object(body["usageMetadata"])
		in, out = "promptTokenCount", "candidatesTokenCount"
	}
	return aiTokenCount(usage[in]), aiTokenCount(usage[out])
}

type aiToolCall struct {
	Name      string
	Arguments any
}

func aiToolCalls(body Object, protocol string) []aiToolCall {
	calls := []aiToolCall{}
	switch protocol {
	case "anthropic":
		for _, raw := range array(body["content"]) {
			b := object(raw)
			if b["type"] == "tool_use" {
				calls = append(calls, aiToolCall{str(b, "name"), b["input"]})
			}
		}
	case "gemini":
		for _, raw := range array(body["candidates"]) {
			for _, part := range array(object(object(raw)["content"])["parts"]) {
				if f := object(object(part)["functionCall"]); f != nil {
					calls = append(calls, aiToolCall{str(f, "name"), f["args"]})
				}
			}
		}
	default:
		rows := array(body["output"])
		if protocol == "openai" {
			choices := array(body["choices"])
			rows = nil
			if len(choices) > 0 {
				rows = array(object(object(choices[0])["message"])["tool_calls"])
			}
		}
		for _, raw := range rows {
			c := object(raw)
			if protocol == "openai_responses" {
				if c["type"] != "function_call" {
					continue
				}
			} else if c["type"] == "function" {
				c = object(c["function"])
			} else {
				c = nil
			}
			var args any
			_ = json.Unmarshal([]byte(str(c, "arguments")), &args)
			calls = append(calls, aiToolCall{str(c, "name"), args})
		}
	}
	return calls
}
func aiContentOutcome(text string, calls []aiToolCall, request Object) string {
	if aiCheckType(request) == "tool_calling" {
		if len(calls) == 0 {
			return "invalid_tool_call"
		}
		tool := object(request["tool"])
		for _, c := range calls {
			if c.Name != str(tool, "name") || !matchesAISchema(c.Arguments, object(tool["parameters"])) {
				return "invalid_tool_call"
			}
		}
		return "ok"
	}
	if aiCheckType(request) == "json_schema" {
		var parsed any
		if json.Unmarshal([]byte(text), &parsed) != nil || !matchesAISchema(parsed, object(request["jsonSchema"])) {
			return "schema_mismatch"
		}
	} else if strings.TrimSpace(text) == "" {
		return "invalid_response"
	}
	if expected := str(request, "expectedText"); expected != "" && !strings.Contains(text, expected) {
		return "response_mismatch"
	}
	return "ok"
}
func aiCheckResponse(status int, body Object, protocol string, request Object) string {
	if status < 200 || status >= 300 {
		return classifyAIResponse(status, body, protocol)
	}
	if body == nil || body["error"] != nil {
		return "invalid_response"
	}
	if aiCheckType(request) == "embeddings" {
		var vector []any
		if protocol == "gemini" {
			vector = array(object(body["embedding"])["values"])
		} else if rows := array(body["data"]); len(rows) > 0 {
			vector = array(object(rows[0])["embedding"])
		}
		if len(vector) == 0 {
			return "invalid_embedding"
		}
		for _, v := range vector {
			if _, ok := aiStrictNumber(v); !ok {
				return "invalid_embedding"
			}
		}
		if dimensions := integer(object(request["embeddings"]), "dimensions"); dimensions > 0 && int64(len(vector)) != dimensions {
			return "invalid_embedding"
		}
		return "ok"
	}
	if aiCheckType(request) == "chat" && classifyAIResponse(status, body, protocol) != "ok" {
		return "invalid_response"
	}
	return aiContentOutcome(aiResponseText(body, protocol), aiToolCalls(body, protocol), request)
}

func aiPerformance(value Object) Object {
	result := Object{"checkType": aiCheckType(value), "stream": value["stream"] == true}
	for _, key := range []string{"ttftMs", "tps", "inputTokens", "outputTokens"} {
		result[key] = value[key]
	}
	return result
}
func (r aiProbeResult) performance() Object {
	value := func(v *float64) any {
		if v == nil {
			return nil
		}
		return *v
	}
	return Object{"ttftMs": value(r.TTFTMS), "tps": value(r.TPS), "inputTokens": value(r.InputTokens), "outputTokens": value(r.OutputTokens), "checkType": r.CheckType, "stream": r.Stream}
}
func aiCostEstimate(model Object, recent []any) Object {
	request := aiModelRequestOptions(model)
	var inTotal, outTotal float64
	inCount, outCount := 0, 0
	for _, raw := range recent {
		p := object(raw)
		if p["outcome"] != "ok" {
			continue
		}
		if n := aiTokenCount(p["inputTokens"]); n != nil {
			inTotal += *n
			inCount++
		}
		if n := aiTokenCount(p["outputTokens"]); n != nil {
			outTotal += *n
			outCount++
		}
	}
	in := math.Max(1, math.Ceil(float64(utf8.RuneCountInString(str(request, "prompt")))/4))
	out := number(request["maxOutputTokens"])
	if inCount > 0 {
		in = inTotal / float64(inCount)
	}
	if outCount > 0 {
		out = outTotal / float64(outCount)
	}
	embeddings := aiCheckType(request) == "embeddings"
	if embeddings {
		out = 0
	}
	checks := float64(0)
	if boolean(model["enabled"]) {
		checks = 30 * 86400 / number(model["intervalSec"])
	}
	var cost any
	if model["inputPricePerMillion"] != nil && (out == 0 || model["outputPricePerMillion"] != nil) {
		cost = checks * (in*number(model["inputPricePerMillion"]) + out*number(model["outputPricePerMillion"])) / 1000000
	}
	basis := "estimated"
	if inCount > 0 && (outCount > 0 || embeddings) {
		basis = "measured"
	} else if inCount > 0 || outCount > 0 {
		basis = "mixed"
	}
	return Object{"monthlyCostUsd": cost, "periodDays": 30, "checksPerMonth": checks, "inputTokensPerCheck": in, "outputTokensPerCheck": out, "inputSampleCount": inCount, "outputSampleCount": outCount, "basis": basis}
}
