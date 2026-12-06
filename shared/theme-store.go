package polaris

import (
	"encoding/json"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

type ThemeStoreTarget string

type ThemeStoreItem struct {
	ID                string             `json:"id"`
	Short             string             `json:"short"`
	Name              string             `json:"name"`
	Description       *string            `json:"description,omitempty"`
	Author            *string            `json:"author,omitempty"`
	Homepage          *string            `json:"homepage,omitempty"`
	Repository        *string            `json:"repository,omitempty"`
	Version           string             `json:"version"`
	DownloadURL       string             `json:"downloadUrl"`
	SHA256            *string            `json:"sha256,omitempty"`
	PreviewImage      *string            `json:"previewImage,omitempty"`
	Screenshots       *[]string          `json:"screenshots,omitempty"`
	Targets           []ThemeStoreTarget `json:"targets"`
	Tags              *[]string          `json:"tags,omitempty"`
	Verified          *bool              `json:"verified,omitempty"`
	MinPolarisVersion *string            `json:"minPolarisVersion,omitempty"`
	UpdatedAt         *string            `json:"updatedAt,omitempty"`
}
type ThemeStoreCatalogItem struct {
	ThemeStoreItem
	Installed        bool    `json:"installed"`
	InstalledVersion *string `json:"installedVersion"`
	UpdateAvailable  bool    `json:"updateAvailable"`
	SourceURL        string  `json:"sourceUrl"`
}
type ThemeStoreRegistry struct {
	Schema    int              `json:"schema"`
	UpdatedAt *string          `json:"updatedAt,omitempty"`
	Themes    []ThemeStoreItem `json:"themes"`
}
type ThemeStoreSource struct {
	URL     string  `json:"url"`
	Name    *string `json:"name,omitempty"`
	Enabled bool    `json:"enabled"`
	Builtin bool    `json:"builtin,omitempty"`
}
type ThemeStoreError struct {
	URL   string `json:"url"`
	Error string `json:"error"`
}

const OfficialThemeStoreURL = "https://raw.githubusercontent.com/XingLingQAQ/UptimePolaris-Themes/main/registry.json"
const themeStoreRegistryBytes = 1 << 20
const themeStoreMaxItems = 200
const themeStoreMaxSources = 10
const themeStoreCacheSeconds = 15 * 60

var themeStoreIDPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,62}$`)
var themeStoreVersionPattern = regexp.MustCompile(`^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$`)
var themeChecksumPattern = regexp.MustCompile(`^[0-9a-fA-F]{64}$`)
var themeStoreLabelPattern = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`)
var themeStoreDotPath = regexp.MustCompile(`(?:^|/)\.{1,2}(?:/|$)|(?i:%2e)`)

func themeStoreText(value any, max int, required bool) bool {
	s, ok := value.(string)
	return ok && utf8.RuneCountInString(s) <= max && (!required || strings.Trim(s, " \t\n\r\v\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff") != "")
}

func themeStoreURL(value any, allowHTTP bool) (string, error) {
	bad := func() (string, error) { return "", failure("theme_store_url_invalid", 400) }
	s, ok := value.(string)
	if !ok || len(s) > 2048 || !regexp.MustCompile(`(?i)^https?://`).MatchString(s) {
		return bad()
	}
	for _, c := range s {
		if c < 0x21 || c > 0x7e || c == '\\' || c == '#' {
			return bad()
		}
	}
	u, err := url.Parse(s)
	if err != nil || u.User != nil || (!allowHTTP && u.Scheme != "https") || themeStoreDotPath.MatchString(strings.SplitN(s, "://", 2)[1]) {
		return bad()
	}
	if _, err := url.PathUnescape(s); err != nil {
		return bad()
	}
	host := strings.ToLower(u.Hostname())
	if !strings.Contains(host, ".") || len(host) > 253 || regexp.MustCompile(`(^|\.)(?:\d+|0x[0-9a-f]+)$`).MatchString(host) {
		return bad()
	}
	for _, label := range strings.Split(host, ".") {
		if !themeStoreLabelPattern.MatchString(label) {
			return bad()
		}
	}
	for _, suffix := range []string{"localhost", "local", "internal", "home", "arpa", "invalid", "test", "example"} {
		if strings.HasSuffix(host, "."+suffix) {
			return bad()
		}
	}
	port := u.Port()
	if port != "" {
		n, err := strconv.Atoi(port)
		if err != nil || n < 1 || n > 65535 || !allowHTTP && n != 443 {
			return bad()
		}
		port = strconv.Itoa(n)
	}
	u.Host = host
	if port != "" && !(u.Scheme == "https" && port == "443" || u.Scheme == "http" && port == "80") {
		u.Host += ":" + port
	}
	if u.Path == "" {
		u.Path = "/"
	}
	u.RawQuery = strings.ReplaceAll(u.RawQuery, "'", "%27")
	return u.String(), nil
}

func themeInstallChecksum(value any) (string, error) {
	if value == nil || value == "" {
		return "", nil
	}
	s, ok := value.(string)
	if !ok || !themeChecksumPattern.MatchString(s) {
		return "", failure("theme_checksum_invalid", 400)
	}
	return strings.ToLower(s), nil
}

func parseThemeStoreRegistry(raw []byte) (*ThemeStoreRegistry, error) {
	if len(raw) > themeStoreRegistryBytes {
		return nil, failure("theme_store_registry_too_large", 400)
	}
	var value Object
	if !utf8.Valid(raw) || json.Unmarshal(raw, &value) != nil || value == nil || !knownFields(value, []string{"schema", "updatedAt", "themes"}) {
		return nil, failure("theme_store_registry_invalid", 400)
	}
	if schema, ok := value["schema"].(float64); !ok || schema != 1 {
		return nil, failure("theme_store_schema_unsupported", 400)
	}
	rows, ok := value["themes"].([]any)
	if !ok || len(rows) > themeStoreMaxItems {
		return nil, failure("theme_store_items_invalid", 400)
	}
	if v, exists := value["updatedAt"]; exists && !themeStoreText(v, 64, true) {
		return nil, failure("theme_store_metadata_invalid", 400)
	}
	ids, shorts := map[string]bool{}, map[string]bool{}
	for _, row := range rows {
		item := object(row)
		if item == nil || !knownFields(item, []string{"id", "short", "name", "description", "author", "homepage", "repository", "version", "downloadUrl", "sha256", "previewImage", "screenshots", "targets", "tags", "verified", "minPolarisVersion", "updatedAt"}) {
			return nil, failure("theme_store_item_invalid", 400)
		}
		id, short := str(item, "id"), str(item, "short")
		if !themeStoreIDPattern.MatchString(id) || ids[id] {
			return nil, failure("theme_store_id_invalid", 400)
		}
		if !themeStoreIDPattern.MatchString(short) || contains([]string{"admin", "api", "assets", "login", "setup"}, short) || shorts[short] {
			return nil, failure("theme_store_short_invalid", 400)
		}
		if !themeStoreText(item["name"], 120, true) {
			return nil, failure("theme_store_name_invalid", 400)
		}
		if !themeStoreText(item["version"], 95, false) || !themeStoreVersionPattern.MatchString(str(item, "version")) {
			return nil, failure("theme_store_version_invalid", 400)
		}
		ids[id], shorts[short] = true, true
		for _, key := range []string{"downloadUrl", "homepage", "repository", "previewImage"} {
			v, exists := item[key]
			if key != "downloadUrl" && !exists {
				continue
			}
			normalized, err := themeStoreURL(v, key != "downloadUrl")
			if err != nil {
				return nil, err
			}
			item[key] = normalized
		}
		if v, exists := item["sha256"]; exists {
			s, ok := v.(string)
			if !ok || !themeChecksumPattern.MatchString(s) {
				return nil, failure("theme_store_sha256_invalid", 400)
			}
			item["sha256"] = strings.ToLower(s)
		}
		targets, ok := item["targets"].([]any)
		seen := map[string]bool{}
		if !ok || len(targets) == 0 || len(targets) > 3 {
			return nil, failure("theme_store_targets_invalid", 400)
		}
		for _, v := range targets {
			target, ok := v.(string)
			if !ok || !contains([]string{"monitor", "agent", "ai"}, target) || seen[target] {
				return nil, failure("theme_store_targets_invalid", 400)
			}
			seen[target] = true
		}
		for _, field := range []struct {
			key string
			max int
		}{{"description", 500}, {"author", 120}, {"updatedAt", 64}} {
			if v, exists := item[field.key]; exists && !themeStoreText(v, field.max, false) {
				return nil, failure("theme_store_metadata_invalid", 400)
			}
		}
		if v, exists := item["minPolarisVersion"]; exists && (!themeStoreText(v, 95, false) || !themeStoreVersionPattern.MatchString(str(item, "minPolarisVersion"))) {
			return nil, failure("theme_store_version_invalid", 400)
		}
		if v, exists := item["verified"]; exists {
			if _, ok := v.(bool); !ok {
				return nil, failure("theme_store_metadata_invalid", 400)
			}
		}
		if v, exists := item["screenshots"]; exists {
			values, ok := v.([]any)
			if !ok || len(values) > 10 {
				return nil, failure("theme_store_screenshots_invalid", 400)
			}
			for i, v := range values {
				normalized, err := themeStoreURL(v, true)
				if err != nil {
					return nil, err
				}
				values[i] = normalized
			}
		}
		if v, exists := item["tags"]; exists {
			values, ok := v.([]any)
			seen := map[string]bool{}
			if !ok || len(values) > 20 {
				return nil, failure("theme_store_tags_invalid", 400)
			}
			for _, v := range values {
				if !themeStoreText(v, 40, true) || seen[v.(string)] {
					return nil, failure("theme_store_tags_invalid", 400)
				}
				seen[v.(string)] = true
			}
		}
	}
	var registry ThemeStoreRegistry
	normalized, _ := json.Marshal(value)
	if err := json.Unmarshal(normalized, &registry); err != nil {
		return nil, err
	}
	return &registry, nil
}

func validateThemeStoreSources(value Object) ([]ThemeStoreSource, error) {
	if value == nil || !knownFields(value, []string{"sources"}) {
		return nil, failure("theme_store_sources_invalid", 400)
	}
	rows, ok := value["sources"].([]any)
	if !ok {
		return nil, failure("theme_store_sources_invalid", 400)
	}
	if len(rows) > themeStoreMaxSources+1 {
		return nil, failure("theme_store_sources_limit", 400)
	}
	seen := map[string]bool{}
	customCount := 0
	sources := []ThemeStoreSource{}
	for _, row := range rows {
		o := object(row)
		if o == nil || !knownFields(o, []string{"url", "name", "enabled", "builtin"}) {
			return nil, failure("theme_store_sources_invalid", 400)
		}
		enabled, ok := o["enabled"].(bool)
		if !ok {
			return nil, failure("theme_store_sources_invalid", 400)
		}
		if v, exists := o["builtin"]; exists {
			if _, ok := v.(bool); !ok {
				return nil, failure("theme_store_sources_invalid", 400)
			}
		}
		source := ThemeStoreSource{Enabled: enabled}
		if v, exists := o["name"]; exists {
			if !themeStoreText(v, 120, true) {
				return nil, failure("theme_store_sources_invalid", 400)
			}
			name := v.(string)
			source.Name = &name
		}
		address, err := themeStoreURL(o["url"], false)
		if err != nil {
			return nil, err
		}
		if seen[address] {
			return nil, failure("theme_store_source_duplicate", 400)
		}
		seen[address] = true
		source.URL = address
		if address == OfficialThemeStoreURL {
			if o["builtin"] == false {
				return nil, failure("theme_store_sources_invalid", 400)
			}
			name := "Uptime Polaris"
			source.Name, source.Builtin = &name, true
		} else {
			if o["builtin"] == true {
				return nil, failure("theme_store_sources_invalid", 400)
			}
			customCount++
			if customCount > themeStoreMaxSources {
				return nil, failure("theme_store_sources_limit", 400)
			}
		}
		sources = append(sources, source)
	}
	return themeStoreSources(sources), nil
}

func themeStoreSources(sources []ThemeStoreSource) []ThemeStoreSource {
	name := "Uptime Polaris"
	result := []ThemeStoreSource{{URL: OfficialThemeStoreURL, Name: &name, Enabled: true, Builtin: true}}
	for _, source := range sources {
		if source.URL == OfficialThemeStoreURL {
			result[0].Enabled = source.Enabled
		} else {
			result = append(result, source)
		}
	}
	return result
}

func themeStoreCatalogItem(item ThemeStoreItem, sourceURL string, installedVersion *string) ThemeStoreCatalogItem {
	return ThemeStoreCatalogItem{ThemeStoreItem: item, Installed: installedVersion != nil, InstalledVersion: installedVersion, UpdateAvailable: installedVersion != nil && *installedVersion != item.Version, SourceURL: sourceURL}
}
