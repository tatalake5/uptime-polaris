package polaris

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"reflect"
	"sort"
	"testing"
	"time"
)

func TestAgentReportIdempotencyFixture(t *testing.T) {
	raw, err := os.ReadFile("../../../../test/fixtures/agent-report-idempotency.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct {
		Report, Summary Object
		Steps           []struct {
			Name                    string
			Observed, Latest        int64
			CPU, LatestCPU, TotalUp float64
			Buckets, Stored         []int64
			Ignored, Deferred       bool
		}
	}
	if err = json.Unmarshal(raw, &fixture); err != nil {
		t.Fatal(err)
	}
	s := newTestServer(t)
	store := s.app.store
	const agentID = "phase2-report"
	const agentToken = "fixture-token"
	if err = store.put(t.Context(), "agent", agentID, Object{"id": agentID, "token": agentToken, "active": true}); err != nil {
		t.Fatal(err)
	}
	// Leave room on both sides of the fixture's time windows.
	base := time.Now().Truncate(time.Minute).Add(time.Minute).Unix()
	for _, step := range fixture.Steps {
		ok := t.Run(step.Name, func(t *testing.T) {
			ctx := t.Context()
			p := clone(fixture.Report)
			p["observed_at"] = base + step.Observed
			object(p["cpu"])["usage"] = step.CPU
			object(p["network"])["totalUp"] = step.TotalUp
			summaries := make([]any, 0, len(step.Buckets))
			for _, offset := range step.Buckets {
				row := clone(fixture.Summary)
				row["bucket_ts"] = base + offset
				if step.Name == "equal-timestamp-conflict" {
					row["sample_count"] = 99
				}
				summaries = append(summaries, row)
			}
			p["summaries"] = summaries
			frame := Object{"jsonrpc": "2.0", "id": step.Name, "method": "report", "params": p}
			status, result := s.request(t, "POST", "/api/public/agent/push/"+agentToken, frame, false)
			expectStatus(t, status, http.StatusOK, result)
			wantACK := Object{"id": step.Name, "ack": true, "ignored": step.Ignored}
			if step.Deferred {
				wantACK["deferred"] = true
			}
			acks := array(result["acks"])
			if len(acks) != 1 || !reflect.DeepEqual(object(acks[0]), wantACK) {
				t.Fatalf("acks = %v, want [%v]", acks, wantACK)
			}
			live, err := store.get(ctx, "machine", agentID)
			if err != nil || integer(live, "reported_at") != base+step.Latest || number(live["cpu_usage"]) != step.LatestCPU {
				t.Fatalf("live=%v err=%v", live, err)
			}
			if load, exists := live["load_1"]; !exists || load != nil {
				t.Fatalf("load_1 = %v (present: %t), want null", load, exists)
			}
			rows, err := store.list(ctx, "machine_history")
			if err != nil {
				t.Fatal(err)
			}
			offsets := make([]int64, 0, len(rows))
			for _, row := range rows {
				offsets = append(offsets, integer(row, "bucket_ts")-base)
				id := fmt.Sprintf("%s:%d", agentID, integer(row, "bucket_ts"))
				if str(row, "id") != id || row["quality"] != "aggregate" {
					t.Fatal(row)
				}
				for key, want := range fixture.Summary {
					if got, exists := row[key]; !exists || got != want {
						t.Fatalf("bucket %s %s: got %v (present: %t), want %v", id, key, got, exists, want)
					}
				}
			}
			sort.Slice(offsets, func(i, j int) bool { return offsets[i] < offsets[j] })
			if !reflect.DeepEqual(offsets, step.Stored) {
				t.Fatalf("buckets = %v, want %v", offsets, step.Stored)
			}
			traffic, err := store.get(ctx, "agent_traffic", agentID)
			wantTraffic := int64(0)
			if step.Latest == 0 {
				wantTraffic = 20
			}
			if err != nil || traffic["tx_bytes"] != float64(wantTraffic) {
				t.Fatalf("traffic=%v err=%v", traffic, err)
			}
		})
		if !ok {
			break
		}
	}
}
