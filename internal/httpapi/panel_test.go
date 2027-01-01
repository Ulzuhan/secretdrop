package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Ulzuhan/secretdrop/internal/auth"
	"github.com/Ulzuhan/secretdrop/internal/store"
)

func TestPanelOwnershipNoReadAndRevoke(t *testing.T) {
	dir := t.TempDir()
	s := creationServer(t, dir)
	h := s.Handler()
	a := s.verifier.Issue(auth.Identity{Sub: "a", Email: "test@demo.invalid"})
	// El mismo correo no implica la misma cuenta.
	b := s.verifier.Issue(auth.Identity{Sub: "b", Email: "test@demo.invalid"})
	page := httptest.NewRecorder()
	h.ServeHTTP(page, createRequest("GET", "/", a, "", ""))
	marker := s.verifier.PanelID(a)
	if marker == "" || strings.Contains(page.Body.String(), a) || !strings.Contains(page.Body.String(), `data-panel-id="`+marker+`"`) || page.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("panel context")
	}
	p := permissionFor(t, h, a)
	create := "/api/secrets/" + p.ID
	list := "/api/account/secrets"
	revoke := list + "/" + p.ID + "/revoke"
	req := func(method, path, cookie string) *http.Request {
		r := createRequest(method, path, cookie, "", "")
		r.Header.Set(panelHeader, s.verifier.PanelID(cookie))
		return r
	}
	call := func(r *http.Request, code int) string { return creationResponse(t, h, r, code) }
	call(createRequest("PUT", create, a, p.Ticket, exampleCreation), 200)
	for _, path := range []string{list, revoke, "/api/creation-tickets"} {
		method := "POST"
		if path == list {
			method = "GET"
		}
		call(req(method, path, ""), 401)
		mismatch := req(method, path, b)
		mismatch.Header.Set(panelHeader, marker)
		call(mismatch, 401)
		if path != "/api/creation-tickets" {
			call(createRequest(method, path, a, "", ""), 401)
			dup := req(method, path, a)
			dup.Header.Add(panelHeader, marker)
			call(dup, 401)
		}
	}
	for _, source := range []string{"https://outside.invalid", "null"} {
		cross := req("POST", revoke, a)
		cross.Header.Set("Origin", source)
		call(cross, 403)
	}
	site := req("POST", revoke, a)
	site.Header.Set("Sec-Fetch-Site", "same-site")
	call(site, 403)
	if call(req("POST", revoke, b), 404) != call(req("POST", list+"/not-a-real-id/revoke", b), 404) {
		t.Fatal("foreign response differs")
	}
	if strings.Contains(call(req("GET", list, b), 200), p.ID) {
		t.Fatal("other owner")
	}
	if strings.Contains(call(req("GET", revoke, a), 404), p.ID) {
		t.Fatal("GET changed state")
	}
	check := func(state string, n int) {
		raw := call(req("GET", list, a), 200)
		var response struct {
			Secrets []store.Link
			Now     int64
		}
		if json.Unmarshal([]byte(raw), &response) != nil || response.Now <= 0 || len(response.Secrets) != 1 || response.Secrets[0].State != state || response.Secrets[0].ID != p.ID || response.Secrets[0].ViewCount != n {
			t.Fatal("panel", raw)
		}
		for _, field := range []string{"ciphertext", "test-iv", `"iv"`, "owner", "email", "ticket", "alias", a, marker} {
			if strings.Contains(raw, field) {
				t.Fatal("unexpected field")
			}
		}
	}
	check("unopened", 0)
	check("unopened", 0)
	call(createRequest("GET", create, "", "", ""), 200)
	check("opened", 1)
	first := call(req("POST", revoke, a), 200)
	if !strings.Contains(first, `"state":"revoked"`) || strings.Contains(first, "ciphertext") {
		t.Fatal(first)
	}
	s = creationServer(t, dir)
	h = s.Handler()
	if first != call(req("POST", revoke, a), 200) {
		t.Fatal("lost confirmation replay")
	}
	check("revoked", 1)
	call(createRequest("PUT", create, a, p.Ticket, exampleCreation), 410)
	// El consumidor anterior sigue recibiendo un 410 genérico. Nunca ve el motivo privado.
	if body := call(createRequest("GET", create, "", "", ""), 410); strings.Contains(body, "revoked") || strings.Contains(body, "ciphertext") {
		t.Fatal("leak")
	}
	if strings.Contains(call(createRequest("GET", "/api/secrets", a, "", ""), 200), p.ID) {
		t.Fatal("legacy list should still only show active items")
	}
	check("revoked", 1)
}

func TestPanelTemporarilyUnavailablePreservesSessionAndPublicLinks(t *testing.T) {
	dir := t.TempDir()
	s := creationServer(t, dir)
	h := s.Handler()
	a := s.verifier.Issue(auth.Identity{Sub: "a", Email: "test@demo.invalid"})
	p := permissionFor(t, h, a)
	path := "/api/secrets/" + p.ID
	list := "/api/account/secrets"
	creationResponse(t, h, createRequest("PUT", path, a, p.Ticket, exampleCreation), 200)
	request := func(method, path string) *http.Request {
		r := createRequest(method, path, a, "", "")
		r.Header.Set(panelHeader, s.verifier.PanelID(a))
		return r
	}
	creationResponse(t, h, request("GET", list), 200)
	file := filepath.Join(dir, "revocaciones.json")
	bad := []byte(`{"a":1,"a":2}`)
	if err := os.WriteFile(file, bad, 0600); err != nil {
		t.Fatal(err)
	}
	for _, r := range []*http.Request{
		request("GET", list), request("POST", list+"/"+p.ID+"/revoke"), request("POST", "/api/creation-tickets"),
		request("GET", "/?lang=es"), request("GET", "/?sso=1"), request("GET", "/api/auth/login"),
	} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 503 || w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("Location") != "" ||
			strings.Contains(w.Body.String(), p.ID) || strings.Contains(w.Body.String(), "demo.invalid") ||
			strings.Contains(w.Header().Get("Set-Cookie"), auth.CookieName) {
			t.Fatalf("unavailable account %s: %d", r.URL.Path, w.Code)
		}
	}
	creationResponse(t, h, createRequest("GET", list, "", "", ""), 401)
	creationResponse(t, h, request("GET", "/v/"+p.ID), 200)
	r := createRequest("POST", path+"/reveal", "", "", "")
	r.Header.Set("X-SecretDrop-Reveal", "AAAAAAAAAAAAAAAAAAAAAA")
	r.Header.Set("Sec-Fetch-Site", "same-origin")
	r.Header.Set("Sec-Fetch-Dest", "empty")
	creationResponse(t, h, r, 200)
	if b, err := os.ReadFile(file); err != nil || string(b) != string(bad) {
		t.Fatal("corrupt file was replaced")
	}
	if err := os.WriteFile(file, []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	if body := creationResponse(t, h, request("GET", list), 200); !strings.Contains(body, `"viewCount":1`) {
		t.Fatal("unexpected read count")
	}
	if err := s.verifier.Revocar("a"); err != nil {
		t.Fatal(err)
	}
	creationResponse(t, h, request("GET", list), 401)
}
