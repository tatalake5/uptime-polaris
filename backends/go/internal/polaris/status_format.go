package polaris

import (
	"bytes"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"math"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

func canonicalJSON(value any) string {
	var out bytes.Buffer
	encoder := json.NewEncoder(&out)
	encoder.SetEscapeHTML(false)
	_ = encoder.Encode(value)
	return strings.TrimSuffix(out.String(), "\n")
}

var incidentStatuses = []string{"investigating", "identified", "monitoring", "resolved"}
var incidentImpacts = []string{"none", "minor", "major", "critical"}
var incidentMonitorID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,128}$`)

func xmlRune(r rune) bool {
	return r == 9 || r == 10 || r == 13 || r >= 32 && r <= 0xd7ff || r >= 0xe000 && r <= 0xfffd || r >= 0x10000 && r <= 0x10ffff
}
func validXMLText(value any, max int) bool {
	s, ok := value.(string)
	if !ok || strings.Trim(s, " \t\n\r\v\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff") == "" || utf8.RuneCountInString(s) > max {
		return false
	}
	for _, r := range s {
		if !xmlRune(r) {
			return false
		}
	}
	return true
}
func validateIncident(value Object, mode string) string {
	if len(value) == 0 {
		return "invalid_request"
	}
	allowed := []string{"title", "status", "impact", "is_public", "monitor_ids", "message"}
	if mode == "patch" {
		allowed = []string{"title", "impact", "is_public", "monitor_ids"}
	}
	if mode == "update" {
		allowed = []string{"status", "message"}
	}
	if !knownFields(value, allowed) {
		return "invalid_request"
	}
	if _, exists := value["title"]; (mode == "create" || exists) && !validXMLText(value["title"], 200) {
		return "invalid_incident_title"
	}
	if _, exists := value["status"]; (mode == "update" || exists) && !contains(incidentStatuses, str(value, "status")) {
		return "invalid_incident_status"
	}
	if _, exists := value["impact"]; exists && !contains(incidentImpacts, str(value, "impact")) {
		return "invalid_incident_impact"
	}
	if v, exists := value["is_public"]; exists {
		if _, ok := v.(bool); !ok {
			return "invalid_incident_visibility"
		}
	}
	if v, exists := value["monitor_ids"]; exists {
		ids, ok := v.([]any)
		if !ok || len(ids) > 100 {
			return "invalid_incident_monitors"
		}
		seen := map[string]bool{}
		for _, id := range ids {
			s, ok := id.(string)
			if !ok || !incidentMonitorID.MatchString(s) || seen[s] {
				return "invalid_incident_monitors"
			}
			seen[s] = true
		}
	}
	if mode != "patch" && !validXMLText(value["message"], 10000) {
		return "invalid_incident_message"
	}
	return ""
}
func xmlText(value string) string {
	value = strings.Map(func(r rune) rune {
		if !xmlRune(r) {
			return '\ufffd'
		}
		return r
	}, value)
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", "\"", "&quot;", "'", "&apos;").Replace(value)
}

type badgeConfig struct {
	metric, style string
	label         *string
}

func parseBadgeOptions(params url.Values) (badgeConfig, string) {
	o := badgeConfig{metric: "status", style: "flat"}
	for _, key := range []string{"metric", "style", "label"} {
		if len(params[key]) > 1 {
			return o, "invalid_request"
		}
	}
	if params.Has("metric") {
		o.metric = params.Get("metric")
	}
	if params.Has("style") {
		o.style = params.Get("style")
	}
	if !contains([]string{"status", "uptime"}, o.metric) {
		return o, "invalid_badge_metric"
	}
	if !contains([]string{"flat", "flat-square"}, o.style) {
		return o, "invalid_badge_style"
	}
	if params.Has("label") {
		label := params.Get("label")
		if !validXMLText(label, 80) {
			return o, "invalid_badge_label"
		}
		o.label = &label
	}
	return o, ""
}
func badgeValue(metric string, statuses, percentages []any) (string, string) {
	if metric == "uptime" {
		total, count := 0.0, 0
		for _, p := range percentages {
			if p != nil && !math.IsNaN(number(p)) && !math.IsInf(number(p), 0) {
				total += number(p)
				count++
			}
		}
		if count == 0 {
			return "unknown", "#71717a"
		}
		percent := math.Round(total/float64(count)*100) / 100
		color := "#ef4444"
		if percent >= 99 {
			color = "#10b981"
		} else if percent >= 95 {
			color = "#f59e0b"
		}
		return fmt.Sprintf("%.2f%%", percent), color
	}
	for _, s := range statuses {
		if s != nil && number(s) == 0 {
			return "down", "#ef4444"
		}
	}
	for _, s := range statuses {
		if s != nil && number(s) == 2 {
			return "degraded", "#f59e0b"
		}
	}
	if len(statuses) == 0 {
		return "unknown", "#71717a"
	}
	for _, s := range statuses {
		if s == nil || number(s) != 1 {
			return "unknown", "#71717a"
		}
	}
	return "operational", "#10b981"
}
func renderBadge(label, value, color, style string) string {
	textWidth := func(text string) int {
		width := 0
		for _, r := range text {
			if r > 255 {
				width += 14
			} else {
				width += 7
			}
		}
		return width
	}
	left, right := textWidth(label)+20, textWidth(value)+20
	width := left + right
	radius := 0
	if style == "flat" {
		radius = 3
	}
	title := xmlText(label + ": " + value)
	ink := "#18181b"
	if color == "#71717a" {
		ink = "#ffffff"
	}
	return fmt.Sprintf(`<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="20" role="img" aria-label="%s"><title>%s</title><clipPath id="r"><rect width="%d" height="20" rx="%d"/></clipPath><g clip-path="url(#r)"><path fill="#52525b" d="M0 0h%dv20H0z"/><path fill="%s" d="M%d 0h%dv20H%dz"/></g><g fill="#ffffff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11"><text x="%s" y="14">%s</text><text fill="%s" x="%s" y="14">%s</text></g></svg>`, width, title, title, width, radius, left, xmlText(color), left, right, left, strconv.FormatFloat(float64(left)/2, 'f', -1, 64), xmlText(label), ink, strconv.FormatFloat(float64(left)+float64(right)/2, 'f', -1, 64), xmlText(value))
}
func outputEtag(body string) string {
	h := fnv.New32a()
	_, _ = h.Write([]byte(body))
	return fmt.Sprintf(`W/"polaris-%08x"`, h.Sum32())
}
func etagMatches(header, etag string) bool {
	for _, part := range strings.Split(header, ",") {
		part = strings.TrimSpace(part)
		if part == "*" || strings.TrimPrefix(part, "W/") == strings.TrimPrefix(etag, "W/") {
			return true
		}
	}
	return false
}
func prometheusLabel(value string) string {
	return strings.NewReplacer("\\", "\\\\", "\"", "\\\"", "\n", "\\n").Replace(value)
}
func prometheusNumber(value float64) string {
	if value == 0 {
		return "0"
	}
	if math.Abs(value) >= 1e-6 && math.Abs(value) < 1e21 {
		return strconv.FormatFloat(value, 'f', -1, 64)
	}
	parts := strings.Split(strconv.FormatFloat(value, 'e', -1, 64), "e")
	exponent, _ := strconv.Atoi(parts[1])
	sign := ""
	if exponent >= 0 {
		sign = "+"
	}
	return parts[0] + "e" + sign + strconv.Itoa(exponent)
}

type metricSample struct {
	labels map[string]string
	value  any
}
type metricFamily struct {
	name, help string
	samples    []metricSample
}

var metricSpecs = [][2]string{
	{"monitor_status", "Monitor status: 0 down, 1 up, 2 warning, 4 pending; NaN unknown."},
	{"monitor_latency_ms", "Latest monitor latency in milliseconds."},
	{"monitor_uptime_ratio", "Monitor availability ratio from retained daily observations."},
	{"agent_online", "Agent online state: 1 online, 0 offline; NaN never reported."},
	{"agent_cpu_usage_percent", "Agent CPU usage in percent."},
	{"agent_memory_used_bytes", "Agent used memory in bytes."},
	{"agent_memory_total_bytes", "Agent total memory in bytes."},
	{"agent_disk_used_bytes", "Agent used disk space in bytes."},
	{"agent_disk_total_bytes", "Agent total disk space in bytes."},
	{"agent_load_1", "Agent one minute load average."},
	{"agent_load_5", "Agent five minute load average."},
	{"agent_load_15", "Agent fifteen minute load average."},
	{"ai_model_status", "AI model state: 1 successful, 0 failed; NaN unavailable or stale."},
	{"ai_model_latency_ms", "Latest AI model latency in milliseconds."},
	{"ai_model_uptime_ratio", "AI model availability ratio from retained observations."},
}

func metricsFamilies(snapshot Object) []metricFamily {
	values := map[string][]metricSample{}
	add := func(name string, labels map[string]string, value any) {
		values[name] = append(values[name], metricSample{labels, value})
	}
	rows := func(key string) []Object {
		out := []Object{}
		for _, v := range array(snapshot[key]) {
			out = append(out, object(v))
		}
		sort.Slice(out, func(i, j int) bool { return str(out[i], "id") < str(out[j], "id") })
		return out
	}
	for _, m := range rows("monitors") {
		labels := map[string]string{"id": str(m, "id"), "name": str(m, "name"), "type": str(m, "type")}
		add("monitor_status", labels, m["status"])
		add("monitor_latency_ms", labels, m["latency"])
		add("monitor_uptime_ratio", labels, m["uptime"])
	}
	for _, a := range rows("agents") {
		labels := map[string]string{"id": str(a, "id"), "name": str(a, "name")}
		add("agent_online", labels, a["online"])
		if a["online"] == nil || number(a["online"]) != 1 {
			continue
		}
		for _, pair := range [][2]string{{"cpu_usage_percent", "cpu_usage"}, {"memory_used_bytes", "mem_used"}, {"memory_total_bytes", "mem_total"}, {"disk_used_bytes", "disk_used"}, {"disk_total_bytes", "disk_total"}, {"load_1", "load_1"}, {"load_5", "load_5"}, {"load_15", "load_15"}} {
			if a[pair[1]] != nil {
				add("agent_"+pair[0], labels, a[pair[1]])
			}
		}
	}
	for _, m := range rows("models") {
		labels := map[string]string{"channel_id": str(m, "channel_id"), "id": str(m, "id"), "name": str(m, "name")}
		add("ai_model_status", labels, m["status"])
		add("ai_model_latency_ms", labels, m["latency"])
		add("ai_model_uptime_ratio", labels, m["uptime"])
	}
	out := []metricFamily{}
	for _, spec := range metricSpecs {
		out = append(out, metricFamily{"polaris_" + spec[0], spec[1], values[spec[0]]})
	}
	return out
}
func renderPrometheus(families []metricFamily) string {
	var out strings.Builder
	for _, f := range families {
		fmt.Fprintf(&out, "# HELP %s %s\n# TYPE %s gauge\n", f.name, f.help, f.name)
		for _, s := range f.samples {
			keys := []string{}
			for k := range s.labels {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			labels := []string{}
			for _, k := range keys {
				labels = append(labels, k+`="`+prometheusLabel(s.labels[k])+`"`)
			}
			v := "NaN"
			if s.value != nil && !math.IsNaN(number(s.value)) && !math.IsInf(number(s.value), 0) {
				v = prometheusNumber(number(s.value))
			}
			fmt.Fprintf(&out, "%s{%s} %s\n", f.name, strings.Join(labels, ","), v)
		}
	}
	return out.String()
}
func renderFeed(format string, meta Object, incidents []Object) string {
	type entry struct{ incident, update Object }
	entries := []entry{}
	stamp := int64(0)
	for _, i := range incidents {
		if !boolean(i["is_public"]) {
			continue
		}
		if integer(i, "updated_at") > stamp {
			stamp = integer(i, "updated_at")
		}
		for _, u := range array(i["updates"]) {
			entries = append(entries, entry{i, object(u)})
		}
	}
	sort.Slice(entries, func(i, j int) bool {
		a, b := entries[i].update, entries[j].update
		if integer(a, "created_at") != integer(b, "created_at") {
			return integer(a, "created_at") > integer(b, "created_at")
		}
		return str(a, "id") < str(b, "id")
	})
	iso := func(ts int64) string { return time.Unix(ts, 0).UTC().Format("2006-01-02T15:04:05Z") }
	date := func(ts int64) string { return time.Unix(ts, 0).UTC().Format("Mon, 02 Jan 2006 15:04:05 GMT") }
	x := xmlText
	origin := str(meta, "origin")
	self := origin + str(meta, "path")
	var out strings.Builder
	if format == "rss" {
		fmt.Fprintf(&out, `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>%s</title><link>%s</link><description>%s</description><lastBuildDate>%s</lastBuildDate>`, x(str(meta, "title")), x(origin+"/"), x(str(meta, "description")), date(stamp))
		for _, e := range entries {
			i, u := e.incident, e.update
			fmt.Fprintf(&out, `<item><guid isPermaLink="false">urn:polaris:incident:%s:update:%s</guid><title>%s</title><link>%s</link><description>%s</description><category>%s</category><pubDate>%s</pubDate></item>`, x(str(i, "id")), x(str(u, "id")), x(str(i, "title")+" — "+str(u, "status")), x(origin+"/#incident-"+str(i, "id")), x(str(u, "message")), x(str(i, "impact")), date(integer(u, "created_at")))
		}
		out.WriteString("</channel></rss>")
		return out.String()
	}
	fmt.Fprintf(&out, `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><id>%s</id><title>%s</title><subtitle>%s</subtitle><link href="%s" rel="self"/><link href="%s"/><updated>%s</updated><author><name>%s</name></author>`, x(self), x(str(meta, "title")), x(str(meta, "description")), x(self), x(origin+"/"), iso(stamp), x(str(meta, "title")))
	for _, e := range entries {
		i, u := e.incident, e.update
		updated := integer(i, "updated_at")
		if integer(u, "created_at") > updated {
			updated = integer(u, "created_at")
		}
		fmt.Fprintf(&out, `<entry><id>urn:polaris:incident:%s:update:%s</id><title>%s</title><link href="%s"/><published>%s</published><updated>%s</updated><category term="%s"/><content type="text">%s</content></entry>`, x(str(i, "id")), x(str(u, "id")), x(str(i, "title")+" — "+str(u, "status")), x(origin+"/#incident-"+str(i, "id")), iso(integer(u, "created_at")), iso(updated), x(str(i, "impact")), x(str(u, "message")))
	}
	out.WriteString("</feed>")
	return out.String()
}
