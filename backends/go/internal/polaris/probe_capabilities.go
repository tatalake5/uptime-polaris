package polaris

import (
	_ "embed"
	"encoding/json"
)

//go:embed probe-capabilities.json
var probeCapabilitiesJSON []byte

var activeProbeTypes = func() []string {
	var types []string
	if err := json.Unmarshal(probeCapabilitiesJSON, &types); err != nil {
		panic(err)
	}
	return types
}()

func isActiveProbeType(kind string) bool { return contains(activeProbeTypes, kind) }

func supportsMonitorProbe(m, live Object) bool {
	if !isActiveProbeType(str(m, "type")) || !contains(stringsOf(live["capabilities"]), "probe_"+str(m, "type")) {
		return false
	}
	for _, addon := range []string{"ssl", "domain", "dns"} {
		if boolean(m["check_"+addon]) && !contains(stringsOf(live["capabilities"]), "probe_"+addon) {
			return false
		}
	}
	return true
}

func probeSourceOptionsError(kind string, o Object, local string) string {
	if code := multiProbeOptionsError(kind, o, local); code != "" {
		return code
	}
	source, present := o["check_source"]
	if !present {
		return ""
	}
	node := object(source)
	if str(node, "type") == local && len(node) == 1 {
		return ""
	}
	if str(node, "type") == "agent" && len(node) == 2 && probeNodeIDPattern.MatchString(str(node, "agent_id")) {
		return ""
	}
	return "check_source_invalid"
}
