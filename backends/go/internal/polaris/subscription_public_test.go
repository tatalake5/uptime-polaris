package polaris

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http/httptest"
	"reflect"
	"strconv"
	"testing"
	"time"
)

func TestSubscriptionPublicVisibilityLifecycle(t *testing.T) {
	for _, category := range []string{"website", "model"} {
		t.Run(category, func(t *testing.T) {
			s := newTestServer(t)
			ctx, stamp := context.Background(), time.Now().Unix()
			config := defaultPresentation()
			config["aiEnabled"], config["aiOnMonitorPage"] = true, true
			if err := s.app.store.put(ctx, "config", "presentation", Object{"config": config, "revision": uuid()}); err != nil {
				t.Fatal(err)
			}
			if err := s.app.store.put(ctx, "config", "settings", Object{"site.syncMonitorIcons": true}); err != nil {
				t.Fatal(err)
			}
			png := []byte{137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0}
			otherCategory := "model"
			if category == "model" {
				otherCategory = "website"
			}
			for _, id := range []string{"main", "control", "other-category"} {
				kind := category
				if id == "other-category" {
					kind = otherCategory
				}
				row := Object{"id": id, "name": id, "category": kind, "enabled": true, "archivedAt": nil, "isPublic": true, "revision": uuid(), "syncRevision": "v1", "intervalSec": 60, "staleAfterSec": 300, "sourceUrl": nil, "sourcePageUrl": "https://status.example.com/", "runtime": subscriptionInitialRuntime()}
				if err := s.app.store.put(ctx, "subscription", id, row); err != nil {
					t.Fatal(err)
				}
				count := 1
				if id == "main" {
					count = 5
				}
				for i := 0; i < count; i++ {
					itemID := id + "-" + string(rune('a'+i))
					source := Object{"sourceItemId": itemID, "name": itemID, "mode": "snapshot", "observation": Object{"status": "up", "fetchedAt": stamp, "observedAt": nil}, "recent": []any{}}
					item := mergeSubscriptionItem(newSubscriptionItem(source, row, i != 3), source, "v1", stamp)
					item["id"], item["isPublic"], item["sortOrder"], item["muted"] = itemID, i != 2, i, i == 1
					if i == 4 {
						item["removedAt"] = stamp
					}
					if err := s.app.store.put(ctx, "subscription_item", itemID, item); err != nil {
						t.Fatal(err)
					}
				}
			}
			if err := s.app.store.put(ctx, "subscription_icon", "main", Object{"subscriptionId": "main", "source": "https://status.example.com/", "bytes": base64.StdEncoding.EncodeToString(png), "contentType": "image/png", "checkedAt": stamp}); err != nil {
				t.Fatal(err)
			}
			request := func(method, path string, body any, admin bool, want int) Object {
				t.Helper()
				r := httptest.NewRequest(method, "https://fixture.test"+path, bytes.NewBufferString(encode(body)))
				r.Header.Set("Content-Type", "application/json")
				if admin {
					r.Header.Set("Authorization", "Bearer "+s.config.AdminToken)
				}
				w := httptest.NewRecorder()
				s.app.Handler().ServeHTTP(w, r)
				if w.Code != want || w.Header().Get("Cache-Control") != "private, no-store" {
					t.Fatalf("%s %s: %d %v %s", method, path, w.Code, w.Header(), w.Body.String())
				}
				if w.Header().Get("Content-Type") == "image/png" {
					if !bytes.Equal(w.Body.Bytes(), png) {
						t.Fatal("icon changed")
					}
					return nil
				}
				var result Object
				if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
					t.Fatal(err)
				}
				if want == 404 && result["error"] != "not_found" {
					t.Fatal(result)
				}
				return result
			}
			path := "/api/admin/subscriptions/main"
			row := object(request("GET", path, nil, true, 200)["subscription"])
			patch := func(changes Object) {
				t.Helper()
				changes["revision"] = row["revision"]
				row = object(request("PATCH", path, changes, true, 200)["subscription"])
			}
			check := func(visible bool) {
				t.Helper()
				wantIDs, wantStatus := []string{"control-a"}, 404
				if visible {
					wantIDs, wantStatus = []string{"control-a", "main-a", "main-b"}, 200
				}
				variants := []string{"", "preview=monitor"}
				if category == "model" {
					variants = []string{"view=ai", "preview=monitor", "preview=ai"}
				}
				for _, variant := range variants {
					admin := variant == "preview=monitor" || variant == "preview=ai"
					base := "/api/public/subscriptions/items?category=" + category + "&" + variant
					ids := []string{}
					for offset := 0; offset <= len(wantIDs); offset++ {
						result := request("GET", base+"&limit=1&offset="+strconv.Itoa(offset), nil, admin, 200)
						items := array(result["items"])
						if integer(result, "total") != int64(len(wantIDs)) || len(items) != min(1, len(wantIDs)-offset) {
							t.Fatal(result)
						}
						if offset+1 < len(wantIDs) {
							if integer(result, "nextOffset") != int64(offset+1) {
								t.Fatal(result)
							}
						} else if result["nextOffset"] != nil {
							t.Fatal(result)
						}
						for _, raw := range items {
							ids = append(ids, str(object(raw), "id"))
						}
					}
					if !reflect.DeepEqual(ids, wantIDs) {
						t.Fatal(ids, wantIDs)
					}
					for _, id := range []string{"main-a", "main-b", "main-c", "main-d", "main-e"} {
						status := 404
						if id == "main-a" || id == "main-b" {
							status = wantStatus
						}
						for _, tail := range []string{"", "/history"} {
							result := request("GET", "/api/public/subscriptions/items/"+id+tail+"?"+variant, nil, admin, status)
							if status == 200 && (tail == "" && str(object(result["item"]), "id") != id || tail != "" && len(array(result["recent"])) != 1) {
								t.Fatal(result)
							}
						}
					}
					request("GET", "/api/public/subscriptions/icons/main?"+variant, nil, admin, wantStatus)
				}
				request("GET", path, nil, true, 200)
				adminItems := request("GET", path+"/items", nil, true, 200)
				if integer(adminItems, "total") != 5 || len(array(adminItems["items"])) != 5 {
					t.Fatal(adminItems)
				}
				request("GET", path+"/items/main-a/history", nil, true, 200)
				request("GET", path+"/icon", nil, true, 200)
			}
			check(true)
			initialRevision := row["revision"]
			patch(Object{"enabled": false})
			check(false)
			adminList := request("GET", "/api/admin/subscriptions?category="+category+"&health=paused", nil, true, 200)
			if integer(adminList, "total") != 1 || integer(object(adminList["summary"]), "paused") != 1 || str(object(array(adminList["items"])[0]), "id") != "main" {
				t.Fatal(adminList)
			}
			request("PATCH", path, Object{"revision": initialRevision, "enabled": true}, true, 409)
			patch(Object{"name": "Edited while paused"})
			check(false)
			patch(Object{"enabled": true})
			check(true)
			for _, changes := range []Object{{"isPublic": false}, {"isPublic": true}, {"archived": true}, {"archived": false}, {"enabled": true}} {
				patch(changes)
				check(boolean(row["enabled"]) && boolean(row["isPublic"]) && row["archivedAt"] == nil)
			}
			request("GET", "/api/public/subscriptions/items?category="+category+"&preview=monitor", nil, false, 401)
			for _, tail := range []string{"", "/history"} {
				request("GET", "/api/public/subscriptions/items/missing"+tail, nil, false, 404)
			}
		})
	}
}
