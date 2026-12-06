package polaris

import "net/url"

func aiModelRequest(config aiProbeConfig) (string, Object) {
	options := config.Request
	if options == nil {
		options = defaultAIRequest()
	}
	prompt, maxTokens := str(options, "prompt"), integer(options, "maxOutputTokens")
	stream := options["stream"] == true
	kind := aiCheckType(options)
	if kind == "embeddings" {
		if config.Protocol == "gemini" {
			payload := Object{"model": "models/" + config.Model, "content": Object{"parts": []Object{{"text": prompt}}}}
			if dim := object(options["embeddings"])["dimensions"]; dim != nil {
				payload["outputDimensionality"] = dim
			}
			return "models/" + url.PathEscape(config.Model) + ":embedContent", payload
		}
		payload := Object{"model": config.Model, "input": prompt, "encoding_format": "float"}
		if dim := object(options["embeddings"])["dimensions"]; dim != nil {
			payload["dimensions"] = dim
		}
		return "embeddings", payload
	}
	messages := []Object{{"role": "user", "content": prompt}}
	var path string
	var defaults, controlled Object
	switch config.Protocol {
	case "openai_responses":
		path = "responses"
		defaults = Object{"input": prompt}
		controlled = Object{"model": config.Model, "max_output_tokens": maxTokens, "stream": stream, "store": false}
	case "anthropic":
		path = "messages"
		defaults = Object{"messages": messages}
		controlled = Object{"model": config.Model, "max_tokens": maxTokens, "stream": stream}
	case "gemini":
		method := "generateContent"
		if stream {
			method = "streamGenerateContent"
		}
		path = "models/" + url.PathEscape(config.Model) + ":" + method
		defaults = Object{"contents": []Object{{"role": "user", "parts": []Object{{"text": prompt}}}}}
		controlled = Object{"generationConfig": Object{"maxOutputTokens": maxTokens}}
	default:
		path = "chat/completions"
		defaults = Object{"messages": messages}
		controlled = Object{"model": config.Model, "max_tokens": maxTokens, "stream": stream}
		if stream {
			controlled["stream_options"] = Object{"include_usage": true}
		}
	}
	payload := mergeAIBody(mergeAIBody(defaults, object(options["body"])), controlled)
	if config.Protocol == "openai" {
		if _, present := object(options["body"])["max_completion_tokens"]; present {
			delete(payload, "max_tokens")
			payload["max_completion_tokens"] = maxTokens
		}
	}
	if kind == "tool_calling" {
		tool := object(options["tool"])
		base := Object{"name": tool["name"]}
		if str(tool, "description") != "" {
			base["description"] = tool["description"]
		}
		switch config.Protocol {
		case "openai":
			base["parameters"], base["strict"] = tool["parameters"], false
			payload["tools"] = []Object{{"type": "function", "function": base}}
			payload["tool_choice"] = Object{"type": "function", "function": Object{"name": tool["name"]}}
		case "openai_responses":
			base["type"], base["parameters"], base["strict"] = "function", tool["parameters"], false
			payload["tools"] = []Object{base}
			payload["tool_choice"] = Object{"type": "function", "name": tool["name"]}
		case "anthropic":
			base["input_schema"] = tool["parameters"]
			payload["tools"] = []Object{base}
			payload["tool_choice"] = Object{"type": "tool", "name": tool["name"]}
		case "gemini":
			base["parametersJsonSchema"] = tool["parameters"]
			payload["tools"] = []Object{{"functionDeclarations": []Object{base}}}
			payload["toolConfig"] = Object{"functionCallingConfig": Object{"mode": "ANY", "allowedFunctionNames": []string{str(tool, "name")}}}
		}
	}
	if kind == "json_schema" {
		format := Object{"type": "json_schema", "name": "polaris_check", "schema": options["jsonSchema"], "strict": false}
		switch config.Protocol {
		case "openai":
			delete(format, "type")
			payload["response_format"] = Object{"type": "json_schema", "json_schema": format}
		case "openai_responses":
			payload["text"] = Object{"format": format}
		case "anthropic":
			payload["output_config"] = Object{"format": Object{"type": "json_schema", "schema": options["jsonSchema"]}}
		case "gemini":
			generation := object(payload["generationConfig"])
			generation["responseMimeType"], generation["responseJsonSchema"] = "application/json", options["jsonSchema"]
		}
	}
	return path, payload
}
