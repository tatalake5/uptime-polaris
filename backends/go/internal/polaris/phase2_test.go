package polaris

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"path/filepath"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestPhase2DueMonitors(t *testing.T) {
	ctx := t.Context()
	store, err := OpenStore(ctx, filepath.Join(t.TempDir(), "schedule.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := store.Close(); err != nil {
			t.Error(err)
		}
	})

	const now int64 = 1000
	for _, row := range []struct {
		id               string
		active           bool
		nextDue, expires int64
	}{
		{id: "new", active: true},
		{id: "due", active: true, nextDue: now - 1, expires: now - 1},
		{id: "due-now", active: true, nextDue: now, expires: now},
		{id: "future", active: true, nextDue: now + 1, expires: now - 1},
		{id: "leased", active: true, nextDue: now - 1, expires: now + 1},
		{id: "paused-due", nextDue: now - 1, expires: now - 1},
		{id: "paused-new"},
	} {
		if err := store.put(ctx, "monitor", row.id, Object{"id": row.id, "active": row.active}); err != nil {
			t.Fatal(err)
		}
		if row.nextDue != 0 {
			query := store.query("INSERT INTO polaris_leases(id,owner,expires_at,next_due) VALUES(?,?,?,?)")
			if _, err := store.db.ExecContext(ctx, query, "monitor:"+row.id, "fixture", row.expires, row.nextDue); err != nil {
				t.Fatal(err)
			}
		}
	}

	for _, tc := range []struct {
		limit int
		want  []string
	}{
		{limit: 10, want: []string{"new", "due", "due-now"}},
		{limit: 2, want: []string{"new", "due"}},
	} {
		rows, err := store.dueMonitors(ctx, now, tc.limit)
		if err != nil {
			t.Fatal(err)
		}
		got := make([]string, 0, len(rows))
		for _, row := range rows {
			got = append(got, str(row, "id"))
		}
		if !slices.Equal(got, tc.want) {
			t.Fatalf("due monitors (limit %d) = %v, want %v", tc.limit, got, tc.want)
		}
	}
}

type phase2WebhookTransport func(*http.Request) (*http.Response, error)

func (f phase2WebhookTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req)
}

func phase2Receive[T any](t *testing.T, ch <-chan T, name string) T {
	t.Helper()
	select {
	case value := <-ch:
		return value
	case <-time.After(3 * time.Second):
		t.Fatalf("timed out waiting for %s", name)
		var zero T
		return zero
	}
}

func TestPhase2NotificationWorkers(t *testing.T) {
	type webhookCall struct {
		message string
		release chan struct{}
	}
	started := make(chan webhookCall, notificationWorkers+2)
	cancelled := make(chan string, notificationWorkers+2)
	finishShutdown := make(chan struct{})
	releaseShutdown := sync.OnceFunc(func() { close(finishShutdown) })
	var inFlight atomic.Int32
	originalTransport := http.DefaultTransport
	http.DefaultTransport = phase2WebhookTransport(func(req *http.Request) (*http.Response, error) {
		var body struct{ Message string }
		decodeErr := json.NewDecoder(req.Body).Decode(&body)
		if err := errors.Join(decodeErr, req.Body.Close()); err != nil {
			return nil, err
		}
		defer inFlight.Add(-1)
		if n := inFlight.Add(1); n > notificationWorkers {
			t.Errorf("%d webhooks in flight, want at most %d", n, notificationWorkers)
		}
		release := make(chan struct{})
		started <- webhookCall{body.Message, release}
		select {
		case <-release:
			return &http.Response{StatusCode: http.StatusNoContent, Body: http.NoBody}, nil
		case <-req.Context().Done():
			if err := req.Context().Err(); !errors.Is(err, context.Canceled) {
				t.Errorf("webhook %s stopped with %v, want context cancellation", body.Message, err)
			}
			cancelled <- body.Message
			<-finishShutdown
			return nil, req.Context().Err()
		}
	})
	t.Cleanup(func() { http.DefaultTransport = originalTransport })

	ctx := t.Context()
	config := DefaultConfig()
	config.DataDir = t.TempDir()
	config.DatabaseURL = filepath.Join(config.DataDir, "workers.sqlite")
	app, err := New(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	closeApp := sync.OnceValue(app.Close)
	t.Cleanup(func() {
		releaseShutdown()
		if err := closeApp(); err != nil {
			t.Error(err)
		}
		app.notificationWG.Wait()
	})
	app.markSetupReady()

	put := func(kind, id string, row Object) {
		t.Helper()
		if err := app.store.put(ctx, kind, id, row); err != nil {
			t.Fatal(err)
		}
	}
	put("notification", "webhook", Object{"id": "webhook", "active": true, "type": "webhook", "config": Object{"url": "https://webhook.test/"}})
	now := time.Now().Unix()
	enqueue := func(message, source string, sequence int) {
		put("agent", source, Object{"id": source, "active": true})
		event := Object{"agentId": source, "monitorType": "agent", "message": message, "status": 0, "at": now}
		put("outbox", message, Object{"id": message, "channel_id": "webhook", "event": event, "sequence": sequence, "created_at": now, "next_at": now, "state": "pending", "attempts": 0})
	}
	enqueue("head", "ordered", 1)
	enqueue("follower", "ordered", 2)
	pending := make(map[string]bool, notificationWorkers)
	for i := 1; i < notificationWorkers; i++ {
		id := fmt.Sprintf("independent-%d", i)
		enqueue(id, id, i+2)
		pending[id] = true
	}
	enqueue("overflow", "overflow", notificationWorkers+2)

	app.deliverPending()
	inProgress := make(map[string]chan struct{}, notificationWorkers)
	for range notificationWorkers {
		call := phase2Receive(t, started, "worker to start a webhook")
		if (call.message != "head" && !pending[call.message]) || inProgress[call.message] != nil {
			t.Fatalf("unexpected webhook while head was blocked: %s", call.message)
		}
		inProgress[call.message] = call.release
	}
	pending["overflow"] = true

	put("monitor", "patrol", Object{"id": "patrol", "type": "push", "active": true, "interval_sec": 60, "options_json": `{"notificationEnabled":false}`})
	put("push", "patrol", Object{"ts": time.Now().Unix(), "status": 1, "message": "heartbeat"})
	cycleDone := make(chan struct{})
	go func() {
		defer close(cycleDone)
		app.cycle(ctx, true)
	}()
	t.Cleanup(func() {
		releaseShutdown()
		<-cycleDone
	})
	phase2Receive(t, cycleDone, "monitor cycle with all webhook workers busy")
	live, err := app.store.get(ctx, "live", "patrol")
	if err != nil || live["st"] != float64(1) {
		t.Fatalf("patrol did not persist the heartbeat: %v, %v", live, err)
	}
	select {
	case call := <-started:
		t.Fatalf("webhook %s started with all %d workers busy", call.message, notificationWorkers)
	case <-time.After(100 * time.Millisecond):
	}

	close(inProgress["head"])
	follower := phase2Receive(t, started, "same-source follower")
	if follower.message != "follower" {
		t.Fatalf("after head, got webhook %s, want follower", follower.message)
	}
	close(follower.release)
	overflow := phase2Receive(t, started, "overflow webhook after a worker freed up")
	if overflow.message != "overflow" {
		t.Fatalf("after follower, got webhook %s, want overflow", overflow.message)
	}

	closed := make(chan error, 1)
	go func() { closed <- closeApp() }()
	for range notificationWorkers {
		message := phase2Receive(t, cancelled, "in-flight webhook cancellation")
		if !pending[message] {
			t.Fatalf("unexpected webhook cancellation: %s", message)
		}
		delete(pending, message)
	}
	select {
	case err := <-closed:
		t.Fatalf("App.Close returned before webhook workers exited: %v", err)
	case <-time.After(100 * time.Millisecond):
	}
	releaseShutdown()
	if err := phase2Receive(t, closed, "App.Close to finish"); err != nil {
		t.Fatal(err)
	}

	store, err := OpenStore(ctx, config.DatabaseURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := store.Close(); err != nil {
			t.Error(err)
		}
	})
	rows, err := store.list(ctx, "outbox")
	if err != nil || len(rows) != notificationWorkers+2 {
		t.Fatalf("outbox after close: %v, %v", rows, err)
	}
	for _, row := range rows {
		wantState, wantAttempts := "pending", float64(0)
		if id := str(row, "id"); id == "head" || id == "follower" {
			wantState, wantAttempts = "delivered", 1
		}
		if row["state"] != wantState || row["attempts"] != wantAttempts {
			t.Fatalf("outbox %v, want state %s and %v attempts", row, wantState, wantAttempts)
		}
	}
	var leases int
	if err := store.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM polaris_leases WHERE id LIKE 'outbox:%'").Scan(&leases); err != nil || leases != 0 {
		t.Fatalf("outbox leases after close = %d, err = %v", leases, err)
	}
}
