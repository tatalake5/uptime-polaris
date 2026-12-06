package polaris

import (
	"bufio"
	"encoding/json"
	"io"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

type aiStreamCall struct {
	name, json string
	value      any
}
type aiStream struct {
	protocol                  string
	request                   Object
	text                      string
	done, failed, finished    bool
	firstMS                   *float64
	endMS                     float64
	inputTokens, outputTokens *float64
	calls                     map[string]*aiStreamCall
}

func newAIStream(protocol string, request Object) *aiStream {
	return &aiStream{protocol: protocol, request: request, calls: map[string]*aiStreamCall{}}
}
func (s *aiStream) content(value any, ms float64) {
	if text, ok := value.(string); ok && text != "" {
		s.text += text
		if s.firstMS == nil {
			s.firstMS = &ms
		}
	}
}
func (s *aiStream) call(id string, name, fragment, value any, ms float64) {
	c := s.calls[id]
	if c == nil {
		c = &aiStreamCall{}
		s.calls[id] = c
	}
	if n, ok := name.(string); ok {
		c.name += n
	}
	if j, ok := fragment.(string); ok {
		c.json += j
	}
	if value != nil {
		c.value = value
	}
	if (c.name != "" || c.json != "") && s.firstMS == nil {
		s.firstMS = &ms
	}
}
func (s *aiStream) usage(body Object) {
	in, out := aiUsage(body, s.protocol)
	if in != nil {
		s.inputTokens = in
	}
	if out != nil {
		s.outputTokens = out
	}
}
func (s *aiStream) event(event, data string, ms float64) {
	if s.done || s.failed {
		return
	}
	if data == "[DONE]" {
		s.done = s.protocol == "openai" && s.finished
		s.failed = !s.done
		s.endMS = ms
		return
	}
	var v Object
	if !utf8.ValidString(data) || json.Unmarshal([]byte(data), &v) != nil || v == nil || v["error"] != nil || event == "error" || v["type"] == "error" {
		s.failed = true
		return
	}
	s.usage(v)
	kind := str(v, "type")
	if kind == "" {
		kind = event
	}
	switch s.protocol {
	case "openai":
		var choice Object
		if rows := array(v["choices"]); len(rows) > 0 {
			choice = object(rows[0])
		}
		delta := object(choice["delta"])
		s.content(delta["content"], ms)
		for _, raw := range array(delta["tool_calls"]) {
			c := object(raw)
			idx := aiTokenCount(c["index"])
			if idx == nil {
				s.failed = true
				return
			}
			f := object(c["function"])
			s.call(strconv.FormatFloat(*idx, 'f', 0, 64), f["name"], f["arguments"], nil, ms)
		}
		if choice["finish_reason"] != nil {
			s.finished = contains([]string{"stop", "length", "tool_calls"}, str(choice, "finish_reason"))
		}
	case "openai_responses":
		if kind == "response.output_text.delta" {
			s.content(v["delta"], ms)
		}
		if kind == "response.output_item.added" && object(v["item"])["type"] == "function_call" {
			if aiTokenCount(v["output_index"]) == nil {
				s.failed = true
				return
			}
			item := object(v["item"])
			s.call(encode(v["output_index"]), item["name"], item["arguments"], nil, ms)
		}
		if kind == "response.function_call_arguments.delta" {
			if aiTokenCount(v["output_index"]) == nil {
				s.failed = true
				return
			}
			s.call(encode(v["output_index"]), nil, v["delta"], nil, ms)
		}
		if kind == "response.completed" {
			response := object(v["response"])
			s.usage(response)
			s.done = response["status"] == "completed"
			s.failed = !s.done
		}
		if kind == "response.failed" || kind == "response.incomplete" {
			s.failed = true
		}
	case "anthropic":
		if kind == "message_start" {
			s.inputTokens, s.outputTokens = aiUsage(object(v["message"]), s.protocol)
		}
		if kind == "content_block_start" {
			block := object(v["content_block"])
			if block["type"] == "text" {
				s.content(block["text"], ms)
			}
			if block["type"] == "tool_use" {
				if aiTokenCount(v["index"]) == nil {
					s.failed = true
					return
				}
				s.call(encode(v["index"]), block["name"], "", block["input"], ms)
			}
		}
		if kind == "content_block_delta" {
			delta := object(v["delta"])
			if delta["type"] == "text_delta" {
				s.content(delta["text"], ms)
			}
			if delta["type"] == "input_json_delta" {
				if aiTokenCount(v["index"]) == nil {
					s.failed = true
					return
				}
				s.call(encode(v["index"]), nil, delta["partial_json"], nil, ms)
			}
		}
		if kind == "message_delta" {
			s.finished = contains([]string{"end_turn", "max_tokens", "stop_sequence", "tool_use"}, str(object(v["delta"]), "stop_reason"))
		}
		if kind == "message_stop" {
			s.done = s.finished
			s.failed = !s.done
		}
	case "gemini":
		var candidate Object
		if rows := array(v["candidates"]); len(rows) > 0 {
			candidate = object(rows[0])
		}
		for _, raw := range array(object(candidate["content"])["parts"]) {
			part := object(raw)
			if part["thought"] == true {
				continue
			}
			s.content(part["text"], ms)
			if f := object(part["functionCall"]); f != nil {
				s.call(strconv.Itoa(len(s.calls)), f["name"], "", f["args"], ms)
			}
		}
		if reason := str(candidate, "finishReason"); reason != "" {
			s.done = contains([]string{"STOP", "MAX_TOKENS"}, reason)
			s.failed = !s.done
		}
	}
	if s.done {
		s.endMS = ms
	}
}
func (s *aiStream) result() aiProbeResult {
	calls := []aiToolCall{}
	for _, c := range s.calls {
		args := c.value
		if c.json != "" {
			args = nil
			_ = json.Unmarshal([]byte(c.json), &args)
		}
		calls = append(calls, aiToolCall{c.name, args})
	}
	content := strings.TrimSpace(s.text) != ""
	if aiCheckType(s.request) == "tool_calling" {
		content = len(calls) > 0
	}
	valid := s.done && !s.failed && s.firstMS != nil && content
	r := aiProbeResult{Outcome: "stream_interrupted", TTFTMS: s.firstMS, InputTokens: s.inputTokens, OutputTokens: s.outputTokens, CheckType: aiCheckType(s.request), Stream: true}
	if valid {
		r.Outcome = aiContentOutcome(s.text, calls, s.request)
		if s.outputTokens != nil && s.endMS > *s.firstMS {
			tps := *s.outputTokens * 1000 / (s.endMS - *s.firstMS)
			r.TPS = &tps
		}
	}
	return r
}

func readAIStream(reader io.Reader, protocol string, request Object, start time.Time) aiProbeResult {
	stream := newAIStream(protocol, request)
	input := bufio.NewReader(io.LimitReader(reader, 2*1024*1024+1))
	var line strings.Builder
	data := []string{}
	event := ""
	cr := false
	size := 0
	firstLine := true
	for !stream.done && !stream.failed {
		ch, err := input.ReadByte()
		if err != nil {
			if err != io.EOF {
				stream.failed = true
			}
			break
		}
		size++
		if size > 2*1024*1024 {
			stream.failed = true
			break
		}
		if ch == '\n' && cr {
			cr = false
			continue
		}
		cr = ch == '\r'
		if ch != '\r' && ch != '\n' {
			line.WriteByte(ch)
			continue
		}
		text := line.String()
		line.Reset()
		if firstLine {
			text = strings.TrimPrefix(text, "\xef\xbb\xbf")
			firstLine = false
		}
		if !utf8.ValidString(text) {
			stream.failed = true
			break
		}
		if text == "" {
			if len(data) > 0 {
				stream.event(event, strings.Join(data, "\n"), elapsed(start))
			}
			event = ""
			data = nil
			continue
		}
		key, value, found := strings.Cut(text, ":")
		if !found {
			value = ""
		}
		value = strings.TrimPrefix(value, " ")
		if key == "event" {
			event = value
		}
		if key == "data" {
			data = append(data, value)
		}
	}
	return stream.result()
}
