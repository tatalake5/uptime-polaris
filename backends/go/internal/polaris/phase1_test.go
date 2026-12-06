package polaris

import (
	"bytes"
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestPhase1ExpiredAndPreemptedProbeCannotCommit(t *testing.T) {
	s := newTestServer(t)
	ctx := context.Background()
	started, finish := make(chan struct{}), make(chan struct{})
	var once sync.Once
	release := func() { once.Do(func() { close(finish) }) }
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-finish
		w.WriteHeader(200)
	}))
	defer target.Close()
	defer release()
	id := s.createMonitor(t, "http", target.URL, Object{})
	m, err := s.app.store.get(ctx, "monitor", id)
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { _, err := s.app.execute(ctx, m, true); done <- err }()
	<-started
	if _, err := s.app.store.db.Exec(s.app.store.query("UPDATE polaris_leases SET expires_at=0 WHERE id=?"), "monitor:"+id); err != nil {
		t.Fatal(err)
	}
	claimed, err := s.app.store.claim(ctx, "monitor:"+id, "new-owner", time.Now().Unix(), 60, true)
	if err != nil || !claimed {
		t.Fatalf("claim: %v %v", claimed, err)
	}
	if _, err := s.app.persistCheck(ctx, m, CheckResult{Status: 0, Message: "new reading"}, Object{}, false, "new-owner"); err != nil {
		t.Fatal(err)
	}
	before, err := s.app.store.get(ctx, "live", id)
	if err != nil {
		t.Fatal(err)
	}
	release()
	if err := <-done; err == nil || err.Error() != "probe_superseded" {
		t.Fatalf("old probe: %v", err)
	}
	after, err := s.app.store.get(ctx, "live", id)
	if err != nil {
		t.Fatal(err)
	}
	if encode(before) != encode(after) {
		t.Fatalf("old probe overwrote newer state: %s", encode(after))
	}
	var count int
	if err := s.app.store.db.QueryRow("SELECT COUNT(*) FROM polaris_readings").Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("obsolete probe wrote history: %d", count)
	}
	if _, err := s.app.store.db.Exec(s.app.store.query("UPDATE polaris_leases SET expires_at=0 WHERE id=?"), "monitor:"+id); err != nil {
		t.Fatal(err)
	}
	if _, err := s.app.persistCheck(ctx, m, CheckResult{Status: 1}, Object{}, true, "new-owner"); err == nil || err.Error() != "probe_superseded" {
		t.Fatalf("expired lease: %v", err)
	}
}

func TestPhase1CorruptStorageStopsWritesAndLogs(t *testing.T) {
	s := newTestServer(t)
	ctx := context.Background()
	if _, err := decodeObject("{"); err == nil {
		t.Fatal("malformed JSON accepted")
	}
	id := s.createMonitor(t, "push", "", Object{})
	m, err := s.app.store.get(ctx, "monitor", id)
	if err != nil {
		t.Fatal(err)
	}
	previous := Object{"st": 1, "fails": 0, "ts": time.Now().Unix()}
	if err := s.app.store.put(ctx, "live", id, previous); err != nil {
		t.Fatal(err)
	}
	if _, err := s.app.store.db.Exec(s.app.store.query("INSERT INTO polaris_documents(kind,id,data,updated_at) VALUES('push',?,'null',0)"), id); err != nil {
		t.Fatal(err)
	}
	if err := s.app.passiveCheck(ctx, m); err == nil {
		t.Fatal("Push parse failure was treated as no heartbeat")
	}
	current, err := s.app.store.get(ctx, "live", id)
	if err != nil || encode(current) != encode(previous) {
		t.Fatalf("Push read failure advanced alerts: %s %v", encode(current), err)
	}
	for _, raw := range []string{"null", "[]", "{}"} {
		if _, err := s.app.store.db.Exec(s.app.store.query("UPDATE polaris_documents SET data=? WHERE kind='live' AND id=?"), raw, id); err != nil {
			t.Fatal(err)
		}
		if _, err := s.app.persistCheck(ctx, m, CheckResult{Status: 0}, Object{}, true); err == nil {
			t.Fatalf("overwrote corrupt live object %q", raw)
		}
		var stored string
		if err := s.app.store.db.QueryRow(s.app.store.query("SELECT data FROM polaris_documents WHERE kind='live' AND id=?"), id).Scan(&stored); err != nil || stored != raw {
			t.Fatalf("corruption overwritten: %s %v", stored, err)
		}
	}
	if _, err := s.app.store.db.Exec(s.app.store.query("DELETE FROM polaris_leases WHERE id=?"), "monitor:"+id); err != nil {
		t.Fatal(err)
	}
	var logs bytes.Buffer
	logger := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&logs, nil)))
	defer slog.SetDefault(logger)
	s.app.cycle(ctx, true)
	if !strings.Contains(logs.String(), `"event":"monitor_check_failed"`) || !strings.Contains(logs.String(), id) {
		t.Fatalf("scheduler hid failure: %s", logs.String())
	}
}
