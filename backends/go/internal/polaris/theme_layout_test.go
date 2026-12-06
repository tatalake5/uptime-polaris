package polaris

import (
	"bytes"
	"io"
	"testing"
)

func themeLayoutDeclarationFixture() Object {
	return Object{
		"allowCustomBlocks": true,
		"blocks":            []any{Object{"type": "hero_block", "label": "Hero", "views": []string{"list"}, "collapsible": false, "removable": false}},
		"defaults":          Object{"list": []any{"hero_block"}},
		"presets":           []any{Object{"id": "compact", "label": "Compact", "list": []any{"hero_block"}}},
	}
}

func themeLayoutManifestFixture() Object {
	manifest := themeManifest()
	themes := manifest["themes"].([]Object)
	themes[0]["layout"] = themeLayoutDeclarationFixture()
	return manifest
}

func themeLayoutPackage(t *testing.T, manifest Object) []byte {
	t.Helper()
	return packageZip(t, manifest, nil)
}

func TestThemeLayoutManifestValidationAndRuntime(t *testing.T) {
	valid := themeLayoutManifestFixture()
	parsedValid, _ := decodeObject(encode(valid))
	if err := validateManifest(parsedValid); err != nil {
		t.Fatal("valid layout manifest rejected", err)
	}
	declaration := themeLayoutDeclarationFixture()
	validPageLayout := Object{
		"version": 1,
		"preset":  "compact",
		"list":    Object{"blocks": []any{Object{"id": "hero", "type": "hero_block", "visible": true}, Object{"id": "notice", "type": "custom_notice", "visible": true, "props": Object{"content": "hello", "tone": "info"}}}},
	}
	if !validateThemePageLayout(validPageLayout, declaration) {
		t.Fatal("valid third-party page layout rejected")
	}
	for name, invalid := range map[string]Object{
		"unknown field":      Object{"allowCustomBlocks": true, "blocks": []any{Object{"type": "hero_block", "label": "Hero", "views": []string{"list"}, "extra": true}}},
		"duplicate block":    Object{"blocks": []any{Object{"type": "hero_block", "label": "Hero", "views": []string{"list"}}, Object{"type": "hero_block", "label": "Again", "views": []string{"list"}}}},
		"custom collision":   Object{"blocks": []any{Object{"type": "divider", "label": "Divider", "views": []string{"list"}}}},
		"undeclared default": Object{"blocks": []any{Object{"type": "hero_block", "label": "Hero", "views": []string{"list"}}}, "defaults": Object{"list": []any{"missing_block"}}},
		"wrong view":         Object{"blocks": []any{Object{"type": "hero_block", "label": "Hero", "views": []string{"list"}}}, "defaults": Object{"detail": []any{"hero_block"}}},
		"custom props":       Object{"blocks": []any{Object{"type": "hero_block", "label": "Hero", "views": []string{"list"}}}, "defaults": Object{"list": []any{"hero_block", Object{"type": "custom_notice", "props": Object{"content": ""}}}}},
	} {
		candidate := clone(valid)
		object(array(candidate["themes"])[0])["layout"] = invalid
		if err := validateManifest(candidate); err == nil {
			t.Fatalf("invalid layout accepted: %s", name)
		}
	}
	tooManyBlocks := themeLayoutDeclarationFixture()
	blocks := array(tooManyBlocks["blocks"])
	for index := 0; index < 32; index++ {
		blocks = append(blocks, Object{"type": "block_" + string(rune('a'+index)), "label": "Block", "views": []string{"list"}})
	}
	tooManyBlocks["blocks"] = blocks
	candidate := clone(valid)
	object(array(candidate["themes"])[0])["layout"] = tooManyBlocks
	if err := validateManifest(candidate); err == nil {
		t.Fatal("more than 32 layout blocks accepted")
	}
	tooManyPresets := themeLayoutDeclarationFixture()
	presets := make([]any, 13)
	for index := range presets {
		presets[index] = Object{"id": "preset_" + string(rune('a'+index)), "label": "Preset", "list": []any{"hero_block"}}
	}
	tooManyPresets["presets"] = presets
	candidate = clone(valid)
	object(array(candidate["themes"])[0])["layout"] = tooManyPresets
	if err := validateManifest(candidate); err == nil {
		t.Fatal("more than 12 layout presets accepted")
	}

	s := newTestServer(t)
	code, installed := s.upload(t, themeLayoutPackage(t, valid))
	expectStatus(t, code, 200, installed)
	_, listed := s.request(t, "GET", "/api/themes", nil, true)
	definitions := array(object(array(object(array(listed["themes"])[0])["versions"])[0])["themes"])
	if len(definitions) != 1 || object(definitions[0])["layout"] == nil {
		t.Fatal("theme list omitted layout definition", listed)
	}
	_, preview := s.request(t, "GET", "/api/themes/fixture/preview?version="+str(installed, "versionKey")+"&theme=status", nil, true)
	if encode(object(preview["definition"])["layout"]) != encode(declaration) {
		t.Fatal("preview omitted layout declaration", preview)
	}
	_, state := s.request(t, "GET", "/api/admin/presentation", nil, true)
	config := object(state["config"])
	page := object(object(config["pages"])["monitor"])
	page["theme"] = Object{"short": "fixture", "version": installed["versionKey"], "theme": "status"}
	page["themeOptions"] = Object{"pageLayout": validPageLayout}
	code, result := s.request(t, "PUT", "/api/admin/presentation", Object{"config": config, "revision": state["revision"]}, true)
	expectStatus(t, code, 200, result)
	response, err := s.client.Get(s.server.URL + "/")
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := io.ReadAll(response.Body)
	_ = response.Body.Close()
	if !bytes.Contains(raw, []byte(`window.polarisTheme = Object.freeze({...window.polarisTheme, options:`)) || !bytes.Contains(raw, []byte(`"pageLayout"`)) {
		t.Fatal("theme shell omitted injected pageLayout options", string(raw))
	}
	_, state = s.request(t, "GET", "/api/admin/presentation", nil, true)
	config = object(state["config"])
	page = object(object(config["pages"])["monitor"])
	layoutBlocks := array(object(object(object(page["themeOptions"])["pageLayout"])["list"])["blocks"])
	object(layoutBlocks[0])["visible"] = false
	code, result = s.request(t, "PUT", "/api/admin/presentation", Object{"config": config, "revision": state["revision"]}, true)
	expectStatus(t, code, 409, result)

	plain := clone(themeManifest())
	plain["id"], plain["short"] = "plain", "plain"
	delete(object(array(plain["themes"])[0]), "layout")
	code, installedPlain := s.upload(t, themeLayoutPackage(t, plain))
	expectStatus(t, code, 200, installedPlain)
	_, state = s.request(t, "GET", "/api/admin/presentation", nil, true)
	config = object(state["config"])
	page = object(object(config["pages"])["monitor"])
	page["theme"] = Object{"short": "plain", "version": installedPlain["versionKey"], "theme": "status"}
	page["themeOptions"] = Object{"pageLayout": validPageLayout}
	code, result = s.request(t, "PUT", "/api/admin/presentation", Object{"config": config, "revision": state["revision"]}, true)
	expectStatus(t, code, 409, result)

}
