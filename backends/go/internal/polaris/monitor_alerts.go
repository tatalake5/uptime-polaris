package polaris

import (
	"math"
	"strings"
	"time"
)

var monitorAlertFields = []string{"alert_fail_threshold", "alert_recovery_threshold", "alert_repeat_interval_sec"}
var monitorAlertOptionFields = append(append([]string{}, monitorAlertFields...), "alert_parent_monitor_id")

const monitorAlertParentMaxDepth = 128

func validateMonitorAlertOptions(o Object) error {
	for _, key := range monitorAlertFields {
		value, present := o[key]
		if !present {
			continue
		}
		minimum, maximum := float64(1), float64(10)
		if key == "alert_repeat_interval_sec" {
			minimum, maximum = 0, 604800
		}
		n := number(value)
		if !validNumber(value) || n != math.Trunc(n) || n < minimum || n > maximum {
			return failure(key+"_invalid", 400)
		}
	}
	if value, present := o["alert_parent_monitor_id"]; present {
		parent, ok := value.(string)
		if !ok || strings.Trim(parent, " \t\n\r\v\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff") == "" {
			return failure("alert_parent_monitor_id_invalid", 400)
		}
	}
	return nil
}

func validateMonitorAlertParent(t *transaction, id string, o Object) error {
	seen := map[string]bool{id: true}
	for parentID := str(o, "alert_parent_monitor_id"); parentID != ""; {
		if seen[parentID] {
			return failure("alert_parent_monitor_cycle", 400)
		}
		seen[parentID] = true
		parent, err := t.get("monitor", parentID)
		if err != nil {
			return err
		}
		if parent == nil {
			return failure("alert_parent_monitor_not_found", 400)
		}
		parentID = str(options(parent), "alert_parent_monitor_id")
	}
	return nil
}

func monitorParentSuppressesAlerts(t *transaction, m Object) (bool, error) {
	seen := map[string]bool{str(m, "id"): true}
	parentID := str(options(m), "alert_parent_monitor_id")
	for depth := 0; parentID != "" && depth < monitorAlertParentMaxDepth; depth++ {
		if seen[parentID] {
			break
		}
		seen[parentID] = true
		parent, err := t.get("monitor", parentID)
		if err != nil {
			return false, err
		}
		if parent == nil {
			break
		}
		if boolean(parent["active"]) {
			live, err := t.get("live", parentID)
			if err != nil {
				return false, err
			}
			if live != nil && integer(live, "st") == 0 {
				return true, nil
			}
		}
		parentID = str(options(parent), "alert_parent_monitor_id")
	}
	return false, nil
}

func clearMonitorAlertParent(t *transaction, id string) error {
	monitors, err := t.list("monitor")
	if err != nil {
		return err
	}
	for _, child := range monitors {
		o := options(child)
		if str(o, "alert_parent_monitor_id") != id {
			continue
		}
		delete(o, "alert_parent_monitor_id")
		child["options_json"] = encode(o)
		child["updated_at"] = time.Now().Unix()
		if err := t.put("monitor", str(child, "id"), child); err != nil {
			return err
		}
	}
	return nil
}

type monitorAlertPolicy struct {
	failThreshold, recoveryThreshold, repeatInterval int64
}

func alertPolicy(m Object, defaultRetries int64) monitorAlertPolicy {
	o := options(m)
	if str(m, "type") == "push" || str(m, "type") == "agent" {
		defaultRetries = 1
	}
	return monitorAlertPolicy{int64(number(fallback(o, "alert_fail_threshold", defaultRetries))), int64(number(fallback(o, "alert_recovery_threshold", 1))), integer(o, "alert_repeat_interval_sec")}
}

func settledMonitorStatus(previous Object) int64 {
	if previous == nil {
		return 1
	}
	if integer(previous, "st") == 4 {
		return int64(number(fallback(previous, "settled_st", 1)))
	}
	return integer(previous, "st")
}

func settleMonitorReading(primary int, warning bool, previous Object, policy monitorAlertPolicy, fresh bool) Object {
	stable := settledMonitorStatus(previous)
	if !fresh && previous != nil {
		return Object{"st": previous["st"], "settled_st": stable, "fails": integer(previous, "fails"), "successes": integer(previous, "successes")}
	}
	fails, successes := int64(0), int64(0)
	status := int64(primary)
	if primary == 4 {
		status = 4
	} else if primary == 0 {
		fails = integer(previous, "fails") + 1
		if stable == 0 || fails >= policy.failThreshold {
			status = 0
		} else if warning {
			status = 2
		} else {
			status = 4
		}
	} else {
		status = 1
		if warning {
			status = 2
		}
		if stable == 0 || stable == 2 && status == 1 {
			successes = integer(previous, "successes") + 1
			if successes < policy.recoveryThreshold {
				status = stable
			} else {
				successes = 0
			}
		}
	}
	settled := status
	if status == 4 {
		settled = stable
	}
	return Object{"st": status, "settled_st": settled, "fails": fails, "successes": successes}
}
