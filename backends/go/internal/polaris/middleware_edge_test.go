package polaris

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"

	"golang.org/x/net/http2"
)

func middlewareReply(t *testing.T, kind string, o Object, reply []byte, consume func(net.Conn)) CheckResult {
	t.Helper()
	address := middlewareMock(t, func(c net.Conn) {
		if consume != nil {
			consume(c)
		}
		_, _ = c.Write(reply)
	})
	a := &App{middleware: &middlewareProber{dial: (&net.Dialer{}).DialContext}}
	return a.probe(t.Context(), Object{"type": kind, "target": address, "timeout_ms": 500, "options_json": encode(o)})
}

func TestMiddlewarePostgresResponses(t *testing.T) {
	consume := func(c net.Conn) {
		var h [4]byte
		if _, err := io.ReadFull(c, h[:]); err != nil {
			return
		}
		_, _ = io.CopyN(io.Discard, c, int64(binary.BigEndian.Uint32(h[:]))-4)
	}
	for _, row := range []struct {
		name string
		tag  byte
		body []byte
		ok   bool
	}{
		{"ok", 'R', []byte{0, 0, 0, 0}, true}, {"cleartext", 'R', []byte{0, 0, 0, 3}, true}, {"md5", 'R', []byte{0, 0, 0, 5, 1, 2, 3, 4}, true},
		{"sasl", 'R', append([]byte{0, 0, 0, 10}, []byte("SCRAM-SHA-256\x00\x00")...), true},
		{"ready", 'Z', []byte{'I'}, true}, {"transaction", 'Z', []byte{'T'}, true},
		{"error", 'E', []byte("Msecret\x00\x00"), false}, {"unknown", 'X', []byte{}, false}, {"bad auth length", 'R', []byte{0, 0, 0, 5}, false},
		{"unknown auth", 'R', []byte{0, 0, 0, 100}, false}, {"bad sasl", 'R', []byte{0, 0, 0, 10, 0}, false}, {"bad ready", 'Z', []byte{'X'}, false},
	} {
		t.Run(row.name, func(t *testing.T) {
			packet := []byte{row.tag}
			packet = binary.BigEndian.AppendUint32(packet, uint32(len(row.body)+4))
			packet = append(packet, row.body...)
			result := middlewareReply(t, "postgres", Object{}, packet, consume)
			if (result.Status == 1) != row.ok {
				t.Fatal(result)
			}
		})
	}
	for _, reply := range [][]byte{{'R', 0, 0, 0, 3}, {'R', 0x7f, 0xff, 0xff, 0xff}, {'R', 0, 0, 0, 8, 0}} {
		if result := middlewareReply(t, "postgres", Object{}, reply, consume); result.Status != 0 {
			t.Fatal(result)
		}
	}
	if result := middlewareReply(t, "postgres", Object{"tls": true}, []byte{'N'}, func(c net.Conn) { b := make([]byte, 8); _, _ = io.ReadFull(c, b) }); result.Status != 0 {
		t.Fatal("accepted TLS refusal")
	}
}

func TestMiddlewareMySQLResponses(t *testing.T) {
	version := []byte("8.0.0\x00")
	body := append([]byte{10}, version...)
	end := len(version)
	body = append(body, make([]byte, 32)...)
	body[end+14] = 0
	body[end+15] = 0x8a
	body[end+16] = 45
	packet := func(b []byte) []byte { return append([]byte{byte(len(b)), byte(len(b) >> 8), 0, 0}, b...) }
	if result := middlewareReply(t, "mysql", Object{}, packet(body), nil); result.Status != 1 {
		t.Fatal(result)
	}
	for _, index := range []int{0, end, end + 13, end + 16, end + 22} {
		b := bytes.Clone(body)
		if index == 0 {
			b[index] = 9
		} else if index == end {
			b[index] = 'x'
		} else if index == end+16 {
			b[index] = 0
		} else {
			b[index] = 1
		}
		if result := middlewareReply(t, "mysql", Object{}, packet(b), nil); result.Status != 0 {
			t.Fatal("accepted malformed greeting", index)
		}
	}
	for _, reply := range [][]byte{{255, 255, 255, 0}, {1, 0, 0, 0, 10}, {34, 0, 0, 0, 10}, {34, 0, 0, 1}, {34, 0, 0, 0, 255}} {
		if result := middlewareReply(t, "mysql", Object{}, reply, nil); result.Status != 0 {
			t.Fatal(result)
		}
	}
	body[end+15] = 2
	if result := middlewareReply(t, "mysql", Object{"tls": true}, packet(body), nil); result.Status != 0 {
		t.Fatal("accepted missing CLIENT_SSL")
	}
}

func TestMiddlewareGRPCResponses(t *testing.T) {
	for _, row := range []struct {
		name                string
		httpStatus          int
		contentType, status string
		body                []byte
		ok                  bool
	}{
		{"serving", 200, "application/grpc", "0", []byte{0, 0, 0, 0, 2, 8, 1}, true},
		{"unknown proto field", 200, "application/grpc+proto", "0", []byte{0, 0, 0, 0, 5, 18, 1, 'x', 8, 1}, true},
		{"not serving", 200, "application/grpc", "0", []byte{0, 0, 0, 0, 2, 8, 2}, false},
		{"grpc error", 200, "application/grpc", "7", []byte{0, 0, 0, 0, 2, 8, 1}, false},
		{"http error", 503, "application/grpc", "0", []byte{0, 0, 0, 0, 2, 8, 1}, false},
		{"missing status", 200, "application/grpc", "", []byte{0, 0, 0, 0, 2, 8, 1}, false},
		{"wrong content", 200, "text/plain", "0", []byte{0, 0, 0, 0, 2, 8, 1}, false},
		{"compressed", 200, "application/grpc", "0", []byte{1, 0, 0, 0, 2, 8, 1}, false},
		{"length mismatch", 200, "application/grpc", "0", []byte{0, 0, 0, 0, 3, 8, 1}, false},
		{"invalid protobuf", 200, "application/grpc", "0", []byte{0, 0, 0, 0, 1, 128}, false},
		{"duplicate status", 200, "application/grpc", "0", []byte{0, 0, 0, 0, 4, 8, 1, 8, 1}, false},
		{"status wrong wire", 200, "application/grpc", "0", []byte{0, 0, 0, 0, 4, 10, 0, 8, 1}, false},
		{"oversized", 200, "application/grpc", "0", make([]byte, 65537), false},
	} {
		t.Run(row.name, func(t *testing.T) {
			address := middlewareMock(t, func(c net.Conn) {
				(&http2.Server{}).ServeConn(c, &http2.ServeConnOpts{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					_, _ = io.Copy(io.Discard, r.Body)
					w.Header().Set("Content-Type", row.contentType)
					w.Header().Set("Trailer", "Grpc-Status, Grpc-Message")
					w.WriteHeader(row.httpStatus)
					_, _ = w.Write(row.body)
					if row.status != "" {
						w.Header().Set("Grpc-Status", row.status)
					}
					w.Header().Set("Grpc-Message", "sensitive-server-value")
				})})
			})
			a := &App{middleware: &middlewareProber{dial: (&net.Dialer{}).DialContext}}
			result := a.probe(t.Context(), Object{"type": "grpc", "target": address, "timeout_ms": 1000, "options_json": "{}"})
			if (result.Status == 1) != row.ok || strings.Contains(result.Message, "sensitive") {
				t.Fatal(result)
			}
		})
	}
}

func TestMiddlewareRedisAndMQTTAuth(t *testing.T) {
	for _, user := range []string{"", "probe"} {
		t.Run("redis/"+user, func(t *testing.T) {
			o := Object{"username": user, "password": "orchid/probe+value"}
			secure, _ := middlewareTestTLS(t)
			addr := middlewareMock(t, middlewareMockProtocol(t, "redis", o, secure, false))
			a := &App{middleware: &middlewareProber{dial: (&net.Dialer{}).DialContext}}
			if result := a.probe(t.Context(), Object{"type": "redis", "target": addr, "timeout_ms": 500, "options_json": encode(o)}); result.Status != 1 {
				t.Fatal(result)
			}
		})
	}
	consume := func(c net.Conn) { _, _ = mockRESP(bufio.NewReader(c)) }
	for _, reply := range [][]byte{[]byte("+NOTPONG\r\n"), []byte("+PONG\n"), []byte("+PONG\x00\r\n"), bytes.Repeat([]byte{'x'}, 4097)} {
		if result := middlewareReply(t, "redis", Object{}, reply, consume); result.Status != 0 {
			t.Fatal(result)
		}
	}
	for _, reply := range [][]byte{{0x20, 2, 0, 1}, {0x20, 2, 0, 5}, {0x20, 2, 1, 0}, {0x21, 2, 0, 0}, {0x20, 3, 0, 0}, {0x20, 2, 0}} {
		if result := middlewareReply(t, "mqtt", Object{}, reply, func(c net.Conn) { _, _ = mockMQTT(c) }); result.Status != 0 {
			t.Fatal(result)
		}
	}
	o := Object{"username": "probe", "password": "orchid/probe+value"}
	address := middlewareMock(t, func(c net.Conn) { _, _ = mockRESP(bufio.NewReader(c)); _, _ = io.Copy(io.Discard, c) })
	a := &App{middleware: &middlewareProber{dial: (&net.Dialer{}).DialContext}}
	result := a.probe(t.Context(), Object{"type": "redis", "target": address, "timeout_ms": 100, "options_json": encode(o)})
	if result.Message != "middleware check timed out" {
		t.Fatal(result)
	}
}

func TestMiddlewarePublicAndPersistence(t *testing.T) {
	s := newTestServer(t)
	ctx := t.Context()
	secret := "orchid/probe+value"
	code, result := s.request(t, "PUT", "/api/admin/settings", Object{"metrics.enabled": true}, true)
	expectStatus(t, code, 200, result)
	for _, kind := range []string{"redis", "mqtt"} {
		code, result = s.request(t, "POST", "/api/monitors", Object{"name": "Secret test", "type": kind, "target": "example.com", "options_json": Object{"username": "probe", "password": secret, "alert_fail_threshold": 1, "notificationEnabled": false}}, true)
		expectStatus(t, code, 201, result)
		id := str(result, "id")
		m, _ := s.app.store.get(ctx, "monitor", id)
		s.app.middleware = &middlewareProber{dial: func(context.Context, string, string) (net.Conn, error) {
			return nil, fmt.Errorf("transport echoed %s", secret)
		}}
		code, result = s.request(t, "POST", "/api/monitors/"+id+"/check", nil, true)
		expectStatus(t, code, 200, result)
		if strings.Contains(encode(result), secret) {
			t.Fatal("manual response leaked")
		}
		for _, path := range []string{"/api/monitors", "/api/monitors/" + id, "/api/events", "/api/overview", "/api/public/status", "/api/public/monitors", "/api/public/monitors/" + fmt.Sprint(integer(m, "num_id")), "/api/public/badge/monitors/" + fmt.Sprint(integer(m, "num_id")) + ".svg", "/metrics"} {
			req, _ := http.NewRequest("GET", s.server.URL+path, nil)
			req.Header.Set("Authorization", "Bearer "+s.app.config.AdminToken)
			res, err := s.client.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			b, _ := io.ReadAll(res.Body)
			res.Body.Close()
			if res.StatusCode != 200 || bytes.Contains(b, []byte(secret)) {
				t.Fatalf("%s: %d %s", path, res.StatusCode, b)
			}
		}
		for _, table := range []string{"live", "event", "outbox"} {
			rows, err := s.app.store.list(ctx, table)
			if err != nil || strings.Contains(encode(rows), secret) {
				t.Fatal("persisted secret", table)
			}
		}
		var message string
		if err := s.app.store.db.QueryRow(s.app.store.query("SELECT message FROM polaris_readings WHERE monitor_id=?"), id).Scan(&message); err != nil || strings.Contains(message, secret) {
			t.Fatal("history leaked", err)
		}
	}
}

func TestMiddlewareCancellationAndLatency(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	a := &App{}
	result := a.probe(ctx, Object{"type": "redis", "target": "example.com", "timeout_ms": 1000, "options_json": "{}"})
	if result.Status != 0 {
		t.Fatal(result)
	}
	address := middlewareMock(t, func(c net.Conn) {
		_, _ = mockRESP(bufio.NewReader(c))
		time.Sleep(20 * time.Millisecond)
		_, _ = io.WriteString(c, "+PONG\r\n")
	})
	a.middleware = &middlewareProber{dial: (&net.Dialer{}).DialContext}
	result = a.probe(t.Context(), Object{"type": "redis", "target": address, "timeout_ms": 500, "options_json": encode(Object{"maxLatencyMs": float64(1)})})
	if result.Status != 2 || result.Message != "response exceeded latency threshold" {
		t.Fatal(result)
	}
}

func TestMiddlewareMailRejections(t *testing.T) {
	for _, row := range []struct {
		name, kind string
		options    Object
		serve      func(net.Conn)
	}{
		{"smtp EHLO rejected", "smtp", Object{}, func(c net.Conn) {
			_, _ = io.WriteString(c, "220 ready\r\n")
			_, _ = middlewareLine(bufio.NewReader(c))
			_, _ = io.WriteString(c, "550 server-sensitive-value\r\n")
		}},
		{"smtp no STARTTLS", "smtp", Object{"starttls": true}, func(c net.Conn) {
			_, _ = io.WriteString(c, "220 ready\r\n")
			_, _ = middlewareLine(bufio.NewReader(c))
			_, _ = io.WriteString(c, "250 no TLS\r\n")
		}},
		{"smtp STARTTLS refused", "smtp", Object{"starttls": true}, func(c net.Conn) {
			r := bufio.NewReader(c)
			_, _ = io.WriteString(c, "220 ready\r\n")
			_, _ = middlewareLine(r)
			_, _ = io.WriteString(c, "250 STARTTLS\r\n")
			_, _ = middlewareLine(r)
			_, _ = io.WriteString(c, "454 server-sensitive-value\r\n")
		}},
		{"smtp invalid TLS", "smtp", Object{"starttls": true}, func(c net.Conn) {
			r := bufio.NewReader(c)
			_, _ = io.WriteString(c, "220 ready\r\n")
			_, _ = middlewareLine(r)
			_, _ = io.WriteString(c, "250 STARTTLS\r\n")
			_, _ = middlewareLine(r)
			_, _ = io.WriteString(c, "220 ready\r\nserver-sensitive-value")
		}},
		{"imap NOOP rejected", "imap", Object{}, func(c net.Conn) {
			_, _ = io.WriteString(c, "* OK ready\r\n")
			_, _ = middlewareLine(bufio.NewReader(c))
			_, _ = io.WriteString(c, "A001 NO server-sensitive-value\r\n")
		}},
		{"imap wrong tag", "imap", Object{}, func(c net.Conn) {
			_, _ = io.WriteString(c, "* OK ready\r\n")
			_, _ = middlewareLine(bufio.NewReader(c))
			_, _ = io.WriteString(c, "A009 OK server-sensitive-value\r\n")
		}},
		{"imap STARTTLS refused", "imap", Object{"starttls": true}, func(c net.Conn) {
			_, _ = io.WriteString(c, "* OK ready\r\n")
			_, _ = middlewareLine(bufio.NewReader(c))
			_, _ = io.WriteString(c, "A000 BAD server-sensitive-value\r\n")
		}},
		{"imap invalid TLS", "imap", Object{"starttls": true}, func(c net.Conn) {
			_, _ = io.WriteString(c, "* OK ready\r\n")
			_, _ = middlewareLine(bufio.NewReader(c))
			_, _ = io.WriteString(c, "A000 OK ready\r\nserver-sensitive-value")
		}},
	} {
		t.Run(row.name, func(t *testing.T) {
			address := middlewareMock(t, row.serve)
			a := &App{middleware: &middlewareProber{dial: (&net.Dialer{}).DialContext}}
			result := a.probe(t.Context(), Object{"type": row.kind, "target": address, "timeout_ms": 500, "options_json": encode(row.options)})
			if result.Status != 0 || result.Message != row.kind+" check failed" {
				t.Fatal(result)
			}
		})
	}
}

func TestMiddlewareTypeChangeDropsCredentials(t *testing.T) {
	s := newTestServer(t)
	for _, next := range []string{"mqtt", "http"} {
		code, result := s.request(t, "POST", "/api/monitors", Object{"name": "Credential", "type": "redis", "target": "example.com", "options_json": Object{"username": "probe", "password": "sensitive-type-change"}}, true)
		expectStatus(t, code, 201, result)
		id := str(result, "id")
		target := "example.com"
		if next == "http" {
			target = "https://example.com"
		}
		code, result = s.request(t, "PUT", "/api/monitors/"+id, Object{"type": next, "target": target}, true)
		expectStatus(t, code, 200, result)
		m, err := s.app.store.get(t.Context(), "monitor", id)
		if err != nil || strings.Contains(encode(m), "sensitive-type-change") {
			t.Fatal("credential crossed type", err)
		}
	}
}
