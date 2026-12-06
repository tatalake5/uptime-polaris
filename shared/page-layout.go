package polaris

import (
	"strings"
	"unicode/utf8"
)

type PageLayoutBlock struct {
	ID        string  `json:"id"`
	Type      string  `json:"type"`
	Visible   bool    `json:"visible"`
	Collapsed *bool   `json:"collapsed,omitempty"`
	Props     *Object `json:"props,omitempty"`
}
type PageLayoutView struct {
	Blocks []PageLayoutBlock `json:"blocks"`
}
type PageLayoutConfig struct {
	Version int             `json:"version"`
	Preset  string          `json:"preset,omitempty"`
	List    *PageLayoutView `json:"list,omitempty"`
	Detail  *PageLayoutView `json:"detail,omitempty"`
}

var adminPanelKinds = []string{"admin_agents", "admin_agent_detail", "admin_monitors", "admin_ai"}
var customBlockTypes = []string{"custom_notice", "custom_markdown", "custom_html", "divider"}
var pageLayoutBuiltins = map[string]map[string][]string{
	"agent": {
		"list":   {"fleet_summary", "world_map", "filter_toolbar", "server_collection"},
		"detail": {"header_identity", "live_gauges", "history_charts", "billing_quota", "outbound_latency", "hardware_sensors", "containers", "network_mounts", "system_meta_map"},
	},
	"monitor": {
		"list":   {"status_banner", "maintenance_banner", "incidents_timeline", "filter_toolbar", "monitor_collection", "ai_overview"},
		"detail": {"monitor_header", "availability_rail", "latency_chart", "multi_node_probe", "http_chain_steps", "probe_addons"},
	},
	"ai": {
		"list":   {"ai_summary", "filter_toolbar", "ai_channel_collection"},
		"detail": {"ai_model_header", "ai_latency_charts", "ai_specialized_checks", "ai_check_history"},
	},
	"admin_agents":       {"list": {"fleet_stats", "region_distribution", "agent_table"}},
	"admin_agent_detail": {"detail": {"header_identity", "admin_actions", "live_gauges", "history_charts", "billing_quota", "outbound_latency", "hardware_sensors", "containers", "network_mounts", "system_meta_map"}},
	"admin_monitors":     {"list": {"monitor_stats", "filter_toolbar", "monitor_table"}},
	"admin_ai":           {"list": {"ai_stats", "ai_channels", "ai_models_table"}},
}

func layoutText(value any, min, max int) bool {
	s, ok := value.(string)
	return ok && utf8.RuneCountInString(s) >= min && utf8.RuneCountInString(s) <= max
}
func layoutNonblank(value any) bool {
	s, ok := value.(string)
	return ok && strings.Trim(s, " \t\n\r\v\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff") != ""
}
func layoutCustomProps(kind string, value any) bool {
	if kind == "divider" && value == nil {
		return true
	}
	props := object(value)
	if props == nil {
		return false
	}
	optional := func(key string, valid func(any) bool) bool {
		v, exists := props[key]
		return !exists || valid(v)
	}
	title := optional("title", func(v any) bool { return layoutText(v, 0, 120) })
	choice := func(key string, choices []string) bool {
		return optional(key, func(v any) bool { s, ok := v.(string); return ok && contains(choices, s) })
	}
	switch kind {
	case "custom_notice":
		return knownFields(props, []string{"title", "content", "tone", "dismissible"}) && title && layoutText(props["content"], 1, 2000) && choice("tone", []string{"info", "success", "warning", "danger"}) && optional("dismissible", func(v any) bool { _, ok := v.(bool); return ok })
	case "custom_markdown":
		return knownFields(props, []string{"title", "content", "cardStyle"}) && title && layoutText(props["content"], 1, 8000) && choice("cardStyle", []string{"card", "well", "plain"})
	case "custom_html":
		return knownFields(props, []string{"title", "html"}) && title && layoutText(props["html"], 1, 8000)
	case "divider":
		return knownFields(props, []string{"label", "spacing"}) && optional("label", func(v any) bool { return layoutText(v, 0, 80) }) && choice("spacing", []string{"sm", "md", "lg"})
	}
	return false
}

func validatePageLayout(kind string, value any) bool {
	views, supported := pageLayoutBuiltins[kind]
	config := object(value)
	if !supported || config == nil || !knownFields(config, []string{"version", "preset", "list", "detail"}) || number(config["version"]) != 1 {
		return false
	}
	if preset, exists := config["preset"]; exists && (!layoutText(preset, 1, 64) || !layoutNonblank(preset)) {
		return false
	}
	for _, name := range []string{"list", "detail"} {
		value, exists := config[name]
		if !exists {
			continue
		}
		builtin, supported := views[name]
		view := object(value)
		blocks, ok := view["blocks"].([]any)
		if !supported || view == nil || !knownFields(view, []string{"blocks"}) || !ok || len(blocks) > 30 {
			return false
		}
		ids := map[string]bool{}
		for _, value := range blocks {
			block := object(value)
			id, kind := str(block, "id"), str(block, "type")
			_, visible := block["visible"].(bool)
			if block == nil || !knownFields(block, []string{"id", "type", "visible", "collapsed", "props"}) || !layoutText(block["id"], 1, 64) || !layoutNonblank(id) || ids[id] || !visible {
				return false
			}
			ids[id] = true
			if v, exists := block["collapsed"]; exists {
				if _, ok := v.(bool); !ok {
					return false
				}
			}
			if v, exists := block["props"]; exists && object(v) == nil {
				return false
			}
			if contains(customBlockTypes, kind) {
				if !layoutCustomProps(kind, block["props"]) {
					return false
				}
			} else if !contains(builtin, kind) {
				return false
			}
		}
	}
	return true
}

func validatePanelLayouts(input Object) (Object, error) {
	layouts := object(input["layouts"])
	if input == nil || !knownFields(input, []string{"layouts"}) || layouts == nil {
		return nil, failure("invalid_panel_layout", 400)
	}
	for kind, layout := range layouts {
		if !contains(adminPanelKinds, kind) || !validatePageLayout(kind, layout) {
			return nil, failure("invalid_panel_layout", 400)
		}
	}
	return layouts, nil
}

func parsePageLayout(kind string, value any) (Object, error) {
	if !validatePageLayout(kind, value) {
		code := "invalid_page_layout"
		if contains(adminPanelKinds, kind) {
			code = "invalid_panel_layout"
		}
		return nil, failure(code, 400)
	}
	return clone(object(value)), nil
}

func defaultPageLayout(kind string) Object {
	config := Object{"version": 1, "preset": "default"}
	for view, types := range pageLayoutBuiltins[kind] {
		blocks := []any{}
		for _, kind := range types {
			blocks = append(blocks, Object{"id": kind, "type": kind, "visible": true})
		}
		config[view] = Object{"blocks": blocks}
	}
	return config
}

func pageLayoutPresets(kind string) Object {
	return Object{"default": defaultPageLayout(kind)}
}
