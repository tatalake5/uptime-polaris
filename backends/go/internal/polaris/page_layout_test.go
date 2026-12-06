package polaris

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func pageLayoutFixture(t *testing.T) Object {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "test", "fixtures", "page-layout.json"))
	if err != nil {
		t.Fatal(err)
	}
	value, err := decodeObject(string(data))
	if err != nil {
		t.Fatal(err)
	}
	return value
}
func layoutBlock(kind string, props any) Object {
	return Object{"id": kind, "type": kind, "visible": true, "props": props}
}
func layoutValue(view string, blocks []any) Object {
	return Object{"version": 1, view: Object{"blocks": blocks}}
}

type layoutCase struct {
	kind  string
	value any
	valid bool
}

func pageLayoutCases(t *testing.T) []layoutCase {
	t.Helper()
	f := pageLayoutFixture(t)
	cases := []layoutCase{}
	add := func(kind string, value any, valid bool) { cases = append(cases, layoutCase{kind, value, valid}) }
	for kind, value := range object(f["builtins"]) {
		views := object(value)
		add(kind, Object{"version": 1}, true)
		for view, value := range views {
			types := stringsOf(value)
			for _, kindType := range types {
				add(kind, layoutValue(view, []any{layoutBlock(kindType, Object{})}), true)
			}
			for _, raw := range array(f["custom"]) {
				custom := object(raw)
				b := layoutBlock(str(custom, "type"), custom["props"])
				b["collapsed"] = false
				add(kind, layoutValue(view, []any{b}), true)
				add(kind, layoutValue(view, []any{Object{"id": "missing", "type": custom["type"], "visible": true}}), str(custom, "type") == "divider")
				required := Object{"content": "x"}
				if str(custom, "type") == "custom_html" {
					required = Object{"html": "x"}
				}
				if str(custom, "type") == "divider" {
					required = Object{}
				}
				add(kind, layoutValue(view, []any{layoutBlock(str(custom, "type"), required)}), true)
			}
			for _, enum := range []struct {
				kind, key string
				values    []string
			}{
				{"custom_notice", "tone", []string{"info", "success", "warning", "danger"}},
				{"custom_markdown", "cardStyle", []string{"card", "well", "plain"}},
				{"divider", "spacing", []string{"sm", "md", "lg"}},
			} {
				for _, value := range enum.values {
					props := Object{enum.key: value}
					if enum.kind != "divider" {
						props["content"] = "x"
					}
					add(kind, layoutValue(view, []any{layoutBlock(enum.kind, props)}), true)
				}
			}
			for custom, invalid := range object(f["invalid_props"]) {
				for _, props := range array(invalid) {
					add(kind, layoutValue(view, []any{layoutBlock(custom, props)}), false)
				}
			}
			for _, b := range array(f["invalid_blocks"]) {
				add(kind, layoutValue(view, []any{b}), false)
			}
			for _, rawViews := range object(f["builtins"]) {
				for _, values := range object(rawViews) {
					for _, other := range stringsOf(values) {
						if !contains(types, other) {
							add(kind, layoutValue(view, []any{layoutBlock(other, Object{})}), false)
						}
					}
				}
			}
			b := layoutBlock(types[0], Object{})
			add(kind, layoutValue(view, []any{b, b}), false)
			for _, n := range []int{30, 31} {
				blocks := []any{}
				for i := 0; i < n; i++ {
					row := clone(b)
					row["id"] = encode(i)
					blocks = append(blocks, row)
				}
				add(kind, layoutValue(view, blocks), n == 30)
			}
			for _, n := range []int{1, 64, 65} {
				row := clone(b)
				row["id"] = strings.Repeat("😀", n)
				add(kind, layoutValue(view, []any{row}), n <= 64)
			}
			for _, n := range []int{64, 65} {
				v := layoutValue(view, []any{b})
				v["preset"] = strings.Repeat("😀", n)
				add(kind, v, n <= 64)
			}
			for _, raw := range array(f["boundaries"]) {
				boundary := object(raw)
				var props Object
				for _, custom := range array(f["custom"]) {
					if str(object(custom), "type") == str(boundary, "type") {
						props = object(object(custom)["props"])
					}
				}
				max := int(integer(boundary, "max"))
				for _, n := range []int{max, max + 1} {
					p := clone(props)
					p[str(boundary, "field")] = strings.Repeat("😀", n)
					add(kind, layoutValue(view, []any{layoutBlock(str(boundary, "type"), p)}), n == max)
				}
			}
		}
		for _, view := range []string{"list", "detail"} {
			if views[view] == nil {
				add(kind, layoutValue(view, []any{}), false)
			}
		}
	}
	for _, v := range array(f["invalid_configs"]) {
		add("agent", v, false)
	}
	add("unknown", Object{"version": 1}, false)
	return cases
}

func TestPageLayoutContract(t *testing.T) {
	f := pageLayoutFixture(t)
	if encode(pageLayoutBuiltins) != encode(f["builtins"]) {
		t.Fatal("whitelist differs from shared fixture")
	}
	for i, row := range pageLayoutCases(t) {
		if got := validatePageLayout(row.kind, row.value); got != row.valid {
			t.Fatalf("case %d %s: %s got %v", i, row.kind, encode(row.value), got)
		}
		parsed, err := parsePageLayout(row.kind, row.value)
		if row.valid {
			if err != nil || encode(parsed) != encode(row.value) {
				t.Fatalf("parse case %d: %v", i, err)
			}
		} else {
			code := "invalid_page_layout"
			if contains(adminPanelKinds, row.kind) {
				code = "invalid_panel_layout"
			}
			apiErr, ok := err.(*apiError)
			if !ok || apiErr.code != code || apiErr.status != 400 {
				t.Fatalf("parse error case %d: %v", i, err)
			}
		}
		if contains([]string{"agent", "monitor", "ai"}, row.kind) {
			valid := row.valid || row.value == nil
			if validateBuiltinThemeOptions(row.kind, Object{"pageLayout": row.value}) != valid {
				t.Fatalf("theme case %d", i)
			}
			config := defaultPresentation()
			object(object(config["pages"])[row.kind])["themeOptions"] = Object{"pageLayout": row.value}
			config = clone(config)
			if validatePresentation(config) != valid {
				t.Fatalf("presentation case %d", i)
			}
		}
	}
	for kind := range pageLayoutBuiltins {
		value := defaultPageLayout(kind)
		if !validatePageLayout(kind, value) || encode(pageLayoutPresets(kind)) != encode(Object{"default": value}) {
			t.Fatal("invalid default", kind)
		}
	}
	for _, kind := range []string{"agent", "monitor", "ai"} {
		page := Object{"theme": nil, "themeOptions": Object{}}
		if resolveBuiltinPageView(kind, page)["pageLayout"] != nil {
			t.Fatal("old data", kind)
		}
		value := defaultPageLayout(kind)
		object(page["themeOptions"])["pageLayout"] = value
		if encode(resolveBuiltinPageView(kind, page)["pageLayout"]) != encode(value) {
			t.Fatal("passthrough", kind)
		}
		config := defaultPresentation()
		full := Object{"version": 1}
		for _, view := range []string{"list", "detail"} {
			blocks := []any{}
			for i := 0; i < 30; i++ {
				b := layoutBlock("custom_html", Object{"html": strings.Repeat("\x00", 8000)})
				b["id"] = encode(i)
				blocks = append(blocks, b)
			}
			full[view] = Object{"blocks": blocks}
		}
		object(object(config["pages"])[kind])["themeOptions"] = Object{"pageLayout": full}
		if !validatePresentation(clone(config)) {
			t.Fatal("full legal layout exceeds old 32KB cap", kind)
		}
	}
	if size := themeOptionsSize(Object{"html": "<>&\u2028\u2029😀\\u2028"}); size != 52 {
		t.Fatal("JSON size parity", size)
	}
	for _, delta := range []int{0, 1} {
		config := defaultPresentation()
		page := object(object(config["pages"])["monitor"])
		page["theme"] = Object{"short": "fixture", "theme": "fixture", "version": "1"}
		page["themeOptions"] = Object{"payload": strings.Repeat("x", themeOptionsMaxBytes-14+delta)}
		if themeOptionsSize(page["themeOptions"]) != themeOptionsMaxBytes+delta || validatePresentation(clone(config)) != (delta == 0) {
			t.Fatal("size limit", delta)
		}
	}
}

func testPanelLayoutsAPI(t *testing.T, s *testServer) {
	t.Helper()
	call := func(method, raw string, auth bool, status int) Object {
		t.Helper()
		r := httptest.NewRequest(method, "/api/admin/panel-layouts", strings.NewReader(raw))
		r.Header.Set("Content-Type", "application/json")
		if auth {
			r.Header.Set("Authorization", "Bearer "+s.config.AdminToken)
		}
		w := httptest.NewRecorder()
		s.app.Handler().ServeHTTP(w, r)
		var result Object
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		expectStatus(t, w.Code, status, result)
		if w.Header().Get("Cache-Control") != "private, no-store" || w.Header().Get("Content-Type") != "application/json; charset=utf-8" {
			t.Fatal("response headers", w.Header())
		}
		if w.Header().Get("X-Content-Type-Options") != "nosniff" || w.Header().Get("Referrer-Policy") != "same-origin" {
			t.Fatal("security headers", w.Header())
		}
		return result
	}
	for _, method := range []string{"GET", "PUT"} {
		if str(call(method, "{}", false, 401), "error") != "unauthorized" {
			t.Fatal("authentication")
		}
	}
	if encode(call("GET", "", true, 200)) != `{"layouts":{}}` {
		t.Fatal("empty state")
	}
	layouts := Object{}
	for _, kind := range adminPanelKinds {
		value := defaultPageLayout(kind)
		for _, view := range []string{"list", "detail"} {
			if v := object(value[view]); v != nil {
				for _, custom := range array(pageLayoutFixture(t)["custom"]) {
					row := object(custom)
					v["blocks"] = append(array(v["blocks"]), layoutBlock(str(row, "type"), row["props"]))
				}
			}
		}
		layouts[kind] = value
	}
	saved := Object{"layouts": layouts}
	if encode(call("PUT", encode(saved), true, 200)) != encode(saved) || encode(call("GET", "", true, 200)) != encode(saved) {
		t.Fatal("round trip")
	}
	stored, err := s.app.store.get(context.Background(), "config", "admin_panel_layouts")
	if err != nil || encode(stored) != encode(saved) {
		t.Fatal("config storage", stored, err)
	}
	invalid := array(pageLayoutFixture(t)["invalid_requests"])
	for _, row := range pageLayoutCases(t) {
		if contains(adminPanelKinds, row.kind) && !row.valid {
			invalid = append(invalid, Object{"layouts": Object{row.kind: row.value}})
		}
	}
	for _, value := range invalid {
		if str(call("PUT", encode(value), true, 400), "error") != "invalid_panel_layout" {
			t.Fatal("error code")
		}
	}
	for _, raw := range []string{"{", `{"layouts":{}} {}`, "null", "[]"} {
		if str(call("PUT", raw, true, 400), "error") != "invalid_panel_layout" {
			t.Fatal("malformed JSON")
		}
	}
	if encode(call("GET", "", true, 200)) != encode(saved) {
		t.Fatal("invalid write replaced layout")
	}
	only := Object{"layouts": Object{"admin_ai": layouts["admin_ai"]}}
	call("PUT", encode(only), true, 200)
	if encode(call("GET", "", true, 200)) != encode(only) {
		t.Fatal("replacement")
	}
	call("PUT", `{"layouts":{}}`, true, 200)
	if encode(call("GET", "", true, 200)) != `{"layouts":{}}` {
		t.Fatal("clear")
	}
}

func testPresentationLayoutsAPI(t *testing.T, s *testServer) {
	t.Helper()
	_, state := s.request(t, "GET", "/api/admin/presentation", nil, true)
	config := object(state["config"])
	for _, kind := range []string{"agent", "monitor", "ai"} {
		code, result := s.request(t, "GET", "/api/public/config?preview="+kind, nil, true)
		expectStatus(t, code, 200, result)
		if object(result["presentation"])["pageLayout"] != nil {
			t.Fatal("old data", kind)
		}
		object(object(config["pages"])[kind])["themeOptions"] = Object{"pageLayout": defaultPageLayout(kind)}
	}
	code, state := s.request(t, "PUT", "/api/admin/presentation", Object{"config": config, "revision": state["revision"]}, true)
	expectStatus(t, code, 200, state)
	config = object(state["config"])
	for _, kind := range []string{"agent", "monitor", "ai"} {
		code, result := s.request(t, "GET", "/api/public/config?preview="+kind, nil, true)
		expectStatus(t, code, 200, result)
		if encode(object(result["presentation"])["pageLayout"]) != encode(defaultPageLayout(kind)) {
			t.Fatal("public layout", kind)
		}
		bad := clone(config)
		object(object(object(bad["pages"])[kind])["themeOptions"])["pageLayout"] = Object{"version": 2}
		code, result = s.request(t, "PUT", "/api/admin/presentation", Object{"config": bad, "revision": state["revision"]}, true)
		expectStatus(t, code, 400, result)
		if str(result, "error") != "invalid_presentation" {
			t.Fatal(result)
		}
		_, current := s.request(t, "GET", "/api/admin/presentation", nil, true)
		if encode(current) != encode(state) {
			t.Fatal("invalid presentation overwrote state")
		}
	}
	for _, kind := range []string{"agent", "monitor", "ai"} {
		object(object(object(config["pages"])[kind])["themeOptions"])["pageLayout"] = nil
	}
	code, state = s.request(t, "PUT", "/api/admin/presentation", Object{"config": config, "revision": state["revision"]}, true)
	expectStatus(t, code, 200, state)
	for _, kind := range []string{"agent", "monitor", "ai"} {
		_, result := s.request(t, "GET", "/api/public/config?preview="+kind, nil, true)
		if object(result["presentation"])["pageLayout"] != nil {
			t.Fatal("explicit null", kind)
		}
	}
}

func TestPanelLayoutsSQLite(t *testing.T) {
	s := newTestServer(t)
	testPanelLayoutsAPI(t, s)
	testPresentationLayoutsAPI(t, s)
}

func TestPanelLayoutsPostgres(t *testing.T) {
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
	name := "polaris_layouts_" + strings.ReplaceAll(uuid(), "-", "")
	if _, err = db.Exec("CREATE DATABASE " + name); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = db.Exec("DROP DATABASE " + name + " WITH (FORCE)"); _ = db.Close() })
	u.Path = "/" + name
	config := DefaultConfig()
	config.DataDir = t.TempDir()
	config.DatabaseURL = u.String()
	config.AdminToken = "layout-fixture"
	config.SetupKey = "layout-setup"
	s := openTestServer(t, config)
	code, result := s.request(t, "POST", "/api/auth/setup", Object{"credential": config.SetupKey, "username": "owner", "password": "layout-test-secret"}, false)
	expectStatus(t, code, 200, result)
	testPanelLayoutsAPI(t, s)
	testPresentationLayoutsAPI(t, s)
}
