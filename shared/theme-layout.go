package polaris

import "regexp"

const themeLayoutMaxRefs = 30
const themeLayoutPropsMaxBytes = 64 * 1024

var themeLayoutTypePattern = regexp.MustCompile(`^[a-z][a-z0-9_]{1,47}$`)
var themeLayoutPresetIDPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,47}$`)
var themeLayoutViews = []string{"list", "detail"}

func themeLayoutArray(value any) ([]any, bool) {
	switch values := value.(type) {
	case []any:
		return values, true
	case []Object:
		result := make([]any, len(values))
		for i := range values {
			result[i] = values[i]
		}
		return result, true
	case []string:
		result := make([]any, len(values))
		for i := range values {
			result[i] = values[i]
		}
		return result, true
	default:
		return nil, false
	}
}

func themeLayoutText(value any, min, max int) bool {
	return layoutText(value, min, max)
}

func themeLayoutNonblank(value string) bool { return layoutNonblank(value) }

func themeLayoutPropsSize(value any) bool { return len(encode(value)) <= themeLayoutPropsMaxBytes }

func themeLayoutCustomAllowed(declaration Object, kind string) bool {
	return declaration["allowCustomBlocks"] != false && contains(customBlockTypes, kind)
}

func themeLayoutBlockMap(declaration Object) map[string]Object {
	result := map[string]Object{}
	blocks, _ := themeLayoutArray(declaration["blocks"])
	for _, value := range blocks {
		block := object(value)
		if block != nil {
			result[str(block, "type")] = block
		}
	}
	return result
}

func themeLayoutRefType(value any) (string, Object, bool) {
	if kind, ok := value.(string); ok {
		return kind, nil, true
	}
	ref := object(value)
	if ref == nil {
		return "", nil, false
	}
	return str(ref, "type"), ref, true
}

func validateThemeLayoutRef(value any, declaration Object, view string, seen map[string]bool) bool {
	kind, ref, ok := themeLayoutRefType(value)
	if !ok || !themeLayoutTypePattern.MatchString(kind) {
		return false
	}
	if ref != nil && !knownFields(ref, []string{"type", "visible", "collapsed", "props"}) {
		return false
	}
	blocks := themeLayoutBlockMap(declaration)
	block := blocks[kind]
	if block == nil && !themeLayoutCustomAllowed(declaration, kind) {
		return false
	}
	if block != nil && !contains(stringsOf(block["views"]), view) {
		return false
	}
	if ref != nil {
		if value, exists := ref["visible"]; exists {
			if _, ok := value.(bool); !ok {
				return false
			}
		}
		if value, exists := ref["collapsed"]; exists {
			if collapsed, ok := value.(bool); !ok || block != nil && block["collapsible"] == false && collapsed {
				return false
			}
		}
		if value, exists := ref["props"]; exists && (object(value) == nil || !themeLayoutPropsSize(value)) {
			return false
		}
	}
	if themeLayoutCustomAllowed(declaration, kind) {
		var props any
		if ref != nil {
			props = ref["props"]
		}
		if !layoutCustomProps(kind, props) {
			return false
		}
	}
	if block != nil && block["repeatable"] != true && seen[kind] {
		return false
	}
	seen[kind] = true
	return true
}

func validateThemeLayoutRefs(value any, declaration Object, view string, requireNonRemovable bool) bool {
	refs, ok := themeLayoutArray(value)
	if !ok || len(refs) > themeLayoutMaxRefs {
		return false
	}
	seen := map[string]bool{}
	for _, ref := range refs {
		if !validateThemeLayoutRef(ref, declaration, view, seen) {
			return false
		}
	}
	if requireNonRemovable {
		requiredBlocks, _ := themeLayoutArray(declaration["blocks"])
		for _, value := range requiredBlocks {
			block := object(value)
			kind := str(block, "type")
			if block == nil || !contains(stringsOf(block["views"]), view) || block["removable"] != false {
				continue
			}
			found := false
			for _, ref := range refs {
				refKind, refObject, _ := themeLayoutRefType(ref)
				if refKind == kind && (refObject == nil || refObject["visible"] != false) {
					found = true
					break
				}
			}
			if !found {
				return false
			}
		}
	}
	return true
}

func validateThemeLayoutDeclaration(value any) bool {
	declaration := object(value)
	if declaration == nil || !knownFields(declaration, []string{"allowCustomBlocks", "blocks", "defaults", "presets"}) {
		return false
	}
	blocks, ok := themeLayoutArray(declaration["blocks"])
	if !ok || len(blocks) < 1 || len(blocks) > 32 {
		return false
	}
	if value, exists := declaration["allowCustomBlocks"]; exists {
		if _, ok := value.(bool); !ok {
			return false
		}
	}
	types := map[string]bool{}
	for _, value := range blocks {
		block := object(value)
		kind := str(block, "type")
		if block == nil || !knownFields(block, []string{"type", "label", "description", "views", "collapsible", "removable", "repeatable"}) || !themeLayoutTypePattern.MatchString(kind) ||
			types[kind] || contains(customBlockTypes, kind) || !themeLayoutText(block["label"], 1, 80) || !themeLayoutNonblank(str(block, "label")) {
			return false
		}
		blockViews, ok := themeLayoutArray(block["views"])
		if !ok || len(blockViews) == 0 || len(blockViews) > len(themeLayoutViews) || len(stringsOf(block["views"])) != len(blockViews) {
			return false
		}
		seenViews := map[string]bool{}
		for _, view := range stringsOf(block["views"]) {
			if !contains(themeLayoutViews, view) || seenViews[view] {
				return false
			}
			seenViews[view] = true
		}
		if value, exists := block["description"]; exists && !themeLayoutText(value, 0, 200) {
			return false
		}
		for _, key := range []string{"collapsible", "removable", "repeatable"} {
			if value, exists := block[key]; exists {
				if _, ok := value.(bool); !ok {
					return false
				}
			}
		}
		types[kind] = true
	}
	if defaults, exists := declaration["defaults"]; exists {
		defaultsObject := object(defaults)
		if defaultsObject == nil || !knownFields(defaultsObject, []string{"list", "detail"}) {
			return false
		}
		for _, view := range themeLayoutViews {
			if refs, exists := defaultsObject[view]; exists && !validateThemeLayoutRefs(refs, declaration, view, true) {
				return false
			}
		}
	}
	if presets, exists := declaration["presets"]; exists {
		rows, ok := themeLayoutArray(presets)
		if !ok || len(rows) > 12 {
			return false
		}
		ids := map[string]bool{}
		for _, value := range rows {
			preset := object(value)
			id := str(preset, "id")
			if preset == nil || !knownFields(preset, []string{"id", "label", "description", "list", "detail"}) || !themeLayoutPresetIDPattern.MatchString(id) || ids[id] ||
				!themeLayoutText(preset["label"], 1, 80) || !themeLayoutNonblank(str(preset, "label")) {
				return false
			}
			if value, exists := preset["description"]; exists && !themeLayoutText(value, 0, 200) {
				return false
			}
			for _, view := range themeLayoutViews {
				if refs, exists := preset[view]; exists && !validateThemeLayoutRefs(refs, declaration, view, true) {
					return false
				}
			}
			ids[id] = true
		}
	}
	return true
}

func validateThemeLayoutViewShape(value any) bool {
	view := object(value)
	if view == nil || !knownFields(view, []string{"blocks"}) {
		return false
	}
	blocks, ok := themeLayoutArray(view["blocks"])
	if !ok || len(blocks) > themeLayoutMaxRefs {
		return false
	}
	ids := map[string]bool{}
	for _, value := range blocks {
		block := object(value)
		id, kind := str(block, "id"), str(block, "type")
		if block == nil || !knownFields(block, []string{"id", "type", "visible", "collapsed", "props"}) || !layoutText(id, 1, 64) || !layoutNonblank(id) || !themeLayoutTypePattern.MatchString(kind) || ids[id] {
			return false
		}
		if _, ok := block["visible"].(bool); !ok {
			return false
		}
		if value, exists := block["collapsed"]; exists {
			if _, ok := value.(bool); !ok {
				return false
			}
		}
		if value, exists := block["props"]; exists && (object(value) == nil || !themeLayoutPropsSize(value)) {
			return false
		}
		if contains(customBlockTypes, kind) && !layoutCustomProps(kind, block["props"]) {
			return false
		}
		ids[id] = true
	}
	return true
}

func validateThemePageLayoutShape(value any) bool {
	config := object(value)
	if config == nil || !knownFields(config, []string{"version", "preset", "list", "detail"}) || number(config["version"]) != 1 {
		return false
	}
	if preset, exists := config["preset"]; exists && (!layoutText(preset, 1, 64) || !layoutNonblank(str(config, "preset"))) {
		return false
	}
	for _, view := range themeLayoutViews {
		if value, exists := config[view]; exists && !validateThemeLayoutViewShape(value) {
			return false
		}
	}
	return true
}

func validateThemeLayoutView(value any, declaration Object, view string) bool {
	viewObject := object(value)
	blocks, ok := themeLayoutArray(viewObject["blocks"])
	if !ok {
		return false
	}
	seenTypes := map[string]bool{}
	declarationBlocks := themeLayoutBlockMap(declaration)
	for _, value := range blocks {
		block := object(value)
		kind := str(block, "type")
		declared := declarationBlocks[kind]
		if declared == nil && !themeLayoutCustomAllowed(declaration, kind) {
			return false
		}
		if declared != nil && !contains(stringsOf(declared["views"]), view) {
			return false
		}
		if declared != nil && declared["collapsible"] == false && boolean(block["collapsed"]) {
			return false
		}
		if declared != nil && declared["repeatable"] != true && seenTypes[kind] {
			return false
		}
		if declared != nil && declared["removable"] == false && !boolean(block["visible"]) {
			return false
		}
		seenTypes[kind] = true
	}
	requiredBlocks, _ := themeLayoutArray(declaration["blocks"])
	for _, value := range requiredBlocks {
		block := object(value)
		if block == nil || !contains(stringsOf(block["views"]), view) || block["removable"] != false {
			continue
		}
		found := false
		for _, value := range blocks {
			item := object(value)
			if str(item, "type") == str(block, "type") && boolean(item["visible"]) {
				found = true
				break
			}
		}
		if !found {
			return false
		}
	}
	return true
}

func validateThemePageLayout(value any, declaration Object) bool {
	config := object(value)
	if !validateThemePageLayoutShape(value) || declaration == nil {
		return false
	}
	if _, exists := config["preset"]; exists {
		found := false
		for _, value := range array(declaration["presets"]) {
			if str(object(value), "id") == str(config, "preset") {
				found = true
				break
			}
		}
		if !found {
			return false
		}
	}
	for _, view := range themeLayoutViews {
		value, exists := config[view]
		if exists && !validateThemeLayoutView(value, declaration, view) {
			return false
		}
		if !exists {
			for _, block := range array(declaration["blocks"]) {
				item := object(block)
				if item != nil && contains(stringsOf(item["views"]), view) && item["removable"] == false {
					return false
				}
			}
		}
	}
	return true
}
