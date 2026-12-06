package polaris

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func themeStoreFixture(t *testing.T) Object {
	t.Helper()
	raw, err := os.ReadFile("../../../../test/fixtures/theme-store.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixture Object
	if err = json.Unmarshal(raw, &fixture); err != nil {
		t.Fatal(err)
	}
	return fixture
}

func assertThemeStoreError(t *testing.T, err error, code string) {
	t.Helper()
	if code == "" {
		if err != nil {
			t.Fatal(err)
		}
		return
	}
	if err == nil || err.Error() != code {
		t.Fatalf("error %v, want %s", err, code)
	}
}

func TestThemeStoreSharedContract(t *testing.T) {
	if OfficialThemeStoreURL != "https://raw.githubusercontent.com/XingLingQAQ/UptimePolaris-Themes/main/registry.json" {
		t.Fatal("unexpected official theme store URL", OfficialThemeStoreURL)
	}
	fixture := themeStoreFixture(t)
	for _, v := range array(fixture["registryCases"]) {
		row := object(v)
		t.Run(str(row, "name"), func(t *testing.T) {
			value := clone(object(fixture["registry"]))
			if field := str(row, "field"); field != "" {
				value[field] = row["value"]
			}
			if field := str(row, "itemField"); field != "" {
				object(array(value["themes"])[0])[field] = row["value"]
			}
			if field := str(row, "remove"); field != "" {
				delete(object(array(value["themes"])[0]), field)
			}
			_, err := parseThemeStoreRegistry([]byte(encode(value)))
			assertThemeStoreError(t, err, str(row, "error"))
		})
	}
	for _, v := range array(fixture["urlCases"]) {
		row := object(v)
		t.Run(str(row, "value"), func(t *testing.T) {
			got, err := themeStoreURL(row["value"], false)
			if normalized := str(row, "normalized"); normalized != "" {
				if err != nil || got != normalized {
					t.Fatal(got, err, normalized)
				}
			} else {
				assertThemeStoreError(t, err, "theme_store_url_invalid")
			}
		})
	}
	registry, err := parseThemeStoreRegistry([]byte(encode(fixture["registry"])))
	if err != nil || *registry.Themes[0].SHA256 != strings.ToLower(*registry.Themes[0].SHA256) {
		t.Fatal(registry, err)
	}
	for _, row := range []struct{ raw, code string }{{"{", "theme_store_registry_invalid"}, {strings.Repeat(" ", themeStoreRegistryBytes+1), "theme_store_registry_too_large"}, {"null", "theme_store_registry_invalid"}} {
		_, err := parseThemeStoreRegistry([]byte(row.raw))
		assertThemeStoreError(t, err, row.code)
	}
	for _, field := range []struct {
		key   string
		limit int
		code  string
	}{{"id", 63, "theme_store_id_invalid"}, {"short", 63, "theme_store_short_invalid"}, {"name", 120, "theme_store_name_invalid"}, {"description", 500, "theme_store_metadata_invalid"}, {"author", 120, "theme_store_metadata_invalid"}} {
		value := clone(object(fixture["registry"]))
		object(array(value["themes"])[0])[field.key] = strings.Repeat("a", field.limit+1)
		_, err := parseThemeStoreRegistry([]byte(encode(value)))
		assertThemeStoreError(t, err, field.code)
	}
	for _, count := range []int{200, 201} {
		value := clone(object(fixture["registry"]))
		rows := []Object{}
		for i := 0; i < count; i++ {
			item := clone(object(array(value["themes"])[0]))
			item["id"], item["short"] = fmt.Sprint("item-", i), fmt.Sprint("item-", i)
			rows = append(rows, item)
		}
		value["themes"] = rows
		_, err := parseThemeStoreRegistry([]byte(encode(value)))
		code := ""
		if count > 200 {
			code = "theme_store_items_invalid"
		}
		assertThemeStoreError(t, err, code)
	}
	example, err := os.ReadFile("../../../../test/fixtures/theme-store-example.json")
	if err != nil {
		t.Fatal(err)
	}
	parsed, err := parseThemeStoreRegistry(example)
	if err != nil {
		t.Fatal(err)
	}
	zip, err := os.ReadFile("../../../../examples/themes/polaris-simple/polaris-simple.zip")
	if err != nil {
		t.Fatal(err)
	}
	digest := sha256.Sum256(zip)
	if parsed.Themes[0].Short != "polaris-simple" || *parsed.Themes[0].SHA256 != hex.EncodeToString(digest[:]) {
		t.Fatal(parsed)
	}
}

type themeStoreRoundTripper func(*http.Request) (*http.Response, error)

func (f themeStoreRoundTripper) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func themeStoreHTTPResponse(status int, raw string) *http.Response {
	return &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(raw)), ContentLength: int64(len(raw))}
}

func TestThemeStoreSourcesAndCatalog(t *testing.T) {
	s := newTestServer(t)
	ctx := context.Background()
	fixture := themeStoreFixture(t)
	registry := object(fixture["registry"])
	customURL := "https://themes.polaris.dev/custom.json"
	failingURL := "https://themes.polaris.dev/failing.json"
	disabledURL := "https://themes.polaris.dev/disabled.json"
	calls := map[string]int{}
	s.app.themeStoreClient = &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }, Transport: themeStoreRoundTripper(func(r *http.Request) (*http.Response, error) {
		calls[r.URL.String()]++
		if r.Header.Get("Accept") != "application/json" {
			t.Error("missing accept header")
		}
		if _, ok := r.Context().Deadline(); !ok {
			t.Error("missing download deadline")
		}
		switch r.URL.String() {
		case OfficialThemeStoreURL:
			return themeStoreHTTPResponse(200, encode(registry)), nil
		case customURL:
			value := clone(registry)
			item := object(array(value["themes"])[0])
			item["id"], item["short"] = "custom", "custom"
			return themeStoreHTTPResponse(200, encode(value)), nil
		case failingURL:
			return themeStoreHTTPResponse(503, "down"), nil
		default:
			t.Error("unexpected fetch", r.URL)
			return themeStoreHTTPResponse(500, ""), nil
		}
	})}
	call := func(method, path string, value any, admin bool, want int) Object {
		t.Helper()
		var raw []byte
		if value != nil {
			raw = []byte(encode(value))
		}
		r := httptest.NewRequest(method, path, bytes.NewReader(raw))
		r.Header.Set("Content-Type", "application/json")
		if admin {
			r.Header.Set("Authorization", "Bearer "+s.config.AdminToken)
		}
		w := httptest.NewRecorder()
		s.app.Handler().ServeHTTP(w, r)
		var out Object
		if json.Unmarshal(w.Body.Bytes(), &out) != nil {
			t.Fatal(w.Body.String())
		}
		expectStatus(t, w.Code, want, out)
		for key, value := range map[string]string{"Cache-Control": "private, no-store", "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin"} {
			if w.Header().Get(key) != value {
				t.Fatal(key, w.Header())
			}
		}
		return out
	}
	for _, route := range []struct{ method, path string }{{"GET", "/api/themes/store"}, {"GET", "/api/themes/store/sources"}, {"PUT", "/api/themes/store/sources"}} {
		call(route.method, route.path, Object{"sources": []any{}}, false, 401)
	}
	defaults := call("GET", "/api/themes/store/sources", nil, true, 200)
	if len(array(defaults["sources"])) != 1 || str(object(array(defaults["sources"])[0]), "url") != OfficialThemeStoreURL {
		t.Fatal(defaults)
	}
	sources := []any{Object{"url": customURL, "name": "Custom", "enabled": true}, Object{"url": failingURL, "enabled": true}, Object{"url": disabledURL, "enabled": false}}
	saved := call("PUT", "/api/themes/store/sources", Object{"sources": sources}, true, 200)
	stored, err := s.app.store.get(ctx, "config", "theme_store_sources")
	if err != nil || stored == nil {
		t.Fatal(stored, err)
	}
	if encode(call("GET", "/api/themes/store/sources", nil, true, 200)) != encode(saved) {
		t.Fatal("sources not persisted")
	}
	for _, invalid := range []any{nil, Object{"sources": []any{Object{"url": "https://127.0.0.1/a", "enabled": true}}}, Object{"sources": []any{sources[0], sources[0]}}, Object{"sources": []any{Object{"url": customURL, "builtin": true, "enabled": true}}}} {
		call("PUT", "/api/themes/store/sources", invalid, true, 400)
		if encode(call("GET", "/api/themes/store/sources", nil, true, 200)) != encode(saved) {
			t.Fatal("invalid PUT changed sources")
		}
	}
	tooMany := []any{}
	for i := 0; i < 11; i++ {
		tooMany = append(tooMany, Object{"url": fmt.Sprintf("https://themes.polaris.dev/%d", i), "enabled": true})
	}
	if out := call("PUT", "/api/themes/store/sources", Object{"sources": tooMany}, true, 400); str(out, "error") != "theme_store_sources_limit" {
		t.Fatal(out)
	}
	if encode(call("GET", "/api/themes/store/sources", nil, true, 200)) != encode(saved) {
		t.Fatal("over-limit PUT changed sources")
	}
	if err := s.app.store.put(ctx, "theme", "fixture", Object{"short": "fixture", "version": "1.0.0"}); err != nil {
		t.Fatal(err)
	}
	result := call("GET", "/api/themes/store", nil, true, 200)
	items, failures := array(result["items"]), array(result["errors"])
	if len(items) != 2 || len(failures) != 1 || str(object(failures[0]), "url") != failingURL || calls[disabledURL] != 0 {
		t.Fatal(result, calls)
	}
	installed := object(items[0])
	expected := clone(object(array(registry["themes"])[0]))
	expected["sha256"] = strings.ToLower(str(expected, "sha256"))
	expected["installed"], expected["installedVersion"], expected["updateAvailable"], expected["sourceUrl"] = true, "1.0.0", true, OfficialThemeStoreURL
	if encode(installed) != encode(expected) {
		t.Fatal("catalog response differs from shared fixture", installed, expected)
	}
	if installed["installed"] != true || installed["installedVersion"] != "1.0.0" || installed["updateAvailable"] != true || installed["sourceUrl"] != OfficialThemeStoreURL {
		t.Fatal(installed)
	}
	if item := object(items[1]); item["installed"] != false || item["installedVersion"] != nil || item["updateAvailable"] != false || item["sourceUrl"] != customURL {
		t.Fatal(item)
	}
	if err := s.app.store.put(ctx, "theme", "fixture", Object{"short": "fixture", "version": "2.0.0"}); err != nil {
		t.Fatal(err)
	}
	result = call("GET", "/api/themes/store", nil, true, 200)
	if object(array(result["items"])[0])["updateAvailable"] != false || calls[OfficialThemeStoreURL] != 1 {
		t.Fatal(result, calls)
	}
	if s.app.themeStore.index.expiresAt.Before(time.Now().Add(899*time.Second)) || s.app.themeStore.index.expiresAt.After(time.Now().Add(901*time.Second)) {
		t.Fatal("cache TTL must be 15 minutes")
	}
	call("GET", "/api/themes/store?refresh=1", nil, true, 200)
	if calls[OfficialThemeStoreURL] != 2 {
		t.Fatal(calls)
	}
	s.app.themeStore.index.expiresAt = time.Now().Add(-time.Second)
	call("GET", "/api/themes/store", nil, true, 200)
	if calls[OfficialThemeStoreURL] != 3 {
		t.Fatal(calls)
	}
	full := array(saved["sources"])
	object(full[0])["enabled"] = false
	call("PUT", "/api/themes/store/sources", Object{"sources": full}, true, 200)
	result = call("GET", "/api/themes/store", nil, true, 200)
	if calls[OfficialThemeStoreURL] != 3 || calls[customURL] != 4 || len(array(result["items"])) != 1 {
		t.Fatal(result, calls)
	}
	call("PUT", "/api/themes/store/sources", Object{"sources": []any{}}, true, 200)
	call("GET", "/api/themes/store", nil, true, 200)
	if calls[OfficialThemeStoreURL] != 4 {
		t.Fatal("PUT did not invalidate cache", calls)
	}
}

func TestThemeStoreSourceLimits(t *testing.T) {
	for _, count := range []int{10, 11} {
		sources := []any{Object{"url": OfficialThemeStoreURL, "enabled": false, "builtin": true}}
		for i := 0; i < count; i++ {
			sources = append(sources, Object{"url": fmt.Sprintf("https://themes.polaris.dev/%d", i), "enabled": true})
		}
		parsed, err := validateThemeStoreSources(Object{"sources": sources})
		if count == 10 {
			if err != nil || len(parsed) != 11 || parsed[0].Enabled {
				t.Fatal(parsed, err)
			}
		} else {
			assertThemeStoreError(t, err, "theme_store_sources_limit")
		}
	}
	_, err := validateThemeStoreSources(Object{"sources": []any{Object{"url": OfficialThemeStoreURL, "enabled": true}, Object{"url": "HTTPS://RAW.GITHUBUSERCONTENT.COM:443/XingLingQAQ/UptimePolaris-Themes/main/registry.json", "enabled": false}}})
	assertThemeStoreError(t, err, "theme_store_source_duplicate")
}

func TestThemeStorePutDuringFetch(t *testing.T) {
	s := newTestServer(t)
	started, release := make(chan struct{}), make(chan struct{})
	s.app.themeStoreClient = &http.Client{Transport: themeStoreRoundTripper(func(r *http.Request) (*http.Response, error) {
		close(started)
		select {
		case <-release:
		case <-r.Context().Done():
			return nil, r.Context().Err()
		}
		return themeStoreHTTPResponse(200, `{"schema":1,"themes":[]}`), nil
	})}
	done := make(chan struct{})
	go func() {
		defer close(done)
		s.app.themeStoreCatalog(context.Background(), themeStoreSources(nil), false)
	}()
	<-started
	r := httptest.NewRequest("PUT", "/api/themes/store/sources", strings.NewReader(`{"sources":[]}`))
	r.Header.Set("Authorization", "Bearer "+s.config.AdminToken)
	w := httptest.NewRecorder()
	written := make(chan struct{})
	go func() { defer close(written); s.app.Handler().ServeHTTP(w, r) }()
	select {
	case <-written:
	case <-time.After(time.Second):
		close(release)
		<-done
		<-written
		t.Fatal("source PUT blocked on remote fetch")
	}
	close(release)
	<-done
	if w.Code != 200 || s.app.themeStore.index != nil {
		t.Fatal("in-flight response repopulated invalidated cache", w.Body.String())
	}
}

func TestThemeStoreFetchBoundaries(t *testing.T) {
	s := newTestServer(t)
	valid := encode(themeStoreFixture(t)["registry"])
	for _, scenario := range []struct{ name, code string }{{"redirect-private", "theme_store_url_invalid"}, {"redirect-chain", "theme_store_fetch_failed"}, {"redirect-safe", ""}, {"oversize", "theme_store_registry_too_large"}, {"stream-oversize", "theme_store_registry_too_large"}, {"invalid-json", "theme_store_registry_invalid"}, {"timeout", "theme_store_fetch_failed"}} {
		t.Run(scenario.name, func(t *testing.T) {
			calls := 0
			s.app.themeStoreClient = &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }, Transport: themeStoreRoundTripper(func(r *http.Request) (*http.Response, error) {
				calls++
				if strings.HasPrefix(scenario.name, "redirect") && (scenario.name != "redirect-safe" || calls == 1) {
					response := themeStoreHTTPResponse(302, "")
					destination := "https://themes.polaris.dev/next"
					if scenario.name == "redirect-private" {
						destination = "https://127.0.0.1/private"
					}
					response.Header.Set("Location", destination)
					return response, nil
				}
				if scenario.name == "timeout" {
					return nil, context.DeadlineExceeded
				}
				if scenario.name == "invalid-json" {
					return themeStoreHTTPResponse(200, "<html>error</html>"), nil
				}
				if strings.Contains(scenario.name, "oversize") {
					response := themeStoreHTTPResponse(200, strings.Repeat(" ", themeStoreRegistryBytes+1))
					if scenario.name == "stream-oversize" {
						response.ContentLength = -1
					}
					return response, nil
				}
				return themeStoreHTTPResponse(200, valid), nil
			})}
			_, err := s.app.readThemeStoreRegistry(context.Background(), OfficialThemeStoreURL)
			assertThemeStoreError(t, err, scenario.code)
			if scenario.name == "redirect-private" && calls != 1 {
				t.Fatal("private redirect fetched", calls)
			}
			if scenario.name == "redirect-chain" && calls != 4 {
				t.Fatal("redirect bound", calls)
			}
		})
	}
	client := s.app.themeStoreClient
	s.app.themeStoreClient = nil
	_, err := s.app.readThemeStoreRegistry(context.Background(), "https://127.0.0.1/a")
	assertThemeStoreError(t, err, "theme_store_url_invalid")
	s.app.themeStoreClient = client
}

func TestThemeInstallChecksum(t *testing.T) {
	s := newTestServer(t)
	ctx := context.Background()
	raw := packageZip(t, themeManifest(), nil)
	digest := sha256.Sum256(raw)
	checksum := hex.EncodeToString(digest[:])
	downloads := 0
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { downloads++; _, _ = w.Write(raw) }))
	defer upstream.Close()
	for _, value := range []any{"bad", 17, strings.Repeat("g", 64), strings.Repeat("a", 64) + "\n"} {
		code, out := s.request(t, "POST", "/api/themes/install", Object{"url": upstream.URL, "sha256": value}, true)
		expectStatus(t, code, 400, out)
		if out["error"] != "theme_checksum_invalid" || downloads != 0 {
			t.Fatal(out, downloads)
		}
	}
	code, out := s.request(t, "POST", "/api/themes/install", Object{"url": upstream.URL, "sha256": strings.Repeat("0", 64)}, true)
	expectStatus(t, code, 422, out)
	if out["error"] != "theme_checksum_mismatch" || len(out) != 1 {
		t.Fatal(out)
	}
	for _, kind := range []string{"theme", "theme_version"} {
		rows, err := s.app.store.list(ctx, kind)
		if err != nil || len(rows) != 0 {
			t.Fatal(kind, rows, err)
		}
	}
	if _, err := os.Stat(filepath.Join(s.config.DataDir, "themes")); !os.IsNotExist(err) {
		t.Fatal("checksum mismatch left files", err)
	}
	for _, value := range []any{checksum, strings.ToUpper(checksum), nil, ""} {
		code, out = s.request(t, "POST", "/api/themes/install", Object{"url": upstream.URL, "sha256": value}, true)
		expectStatus(t, code, 200, out)
	}
	code, out = s.request(t, "POST", "/api/themes/install", Object{"url": upstream.URL}, true)
	expectStatus(t, code, 200, out)
	code, out = s.upload(t, raw)
	expectStatus(t, code, 200, out)
}
