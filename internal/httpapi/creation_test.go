package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Ulzuhan/secretdrop/internal/auth"
	"github.com/Ulzuhan/secretdrop/internal/store"
)

const exampleCreation = `{"ciphertext":"test-ciphertext","iv":"test-iv","maxViews":2,"ttlHours":1}`

func creationServer(t *testing.T, dir string) *Server {
	t.Helper()
	s := store.New(dir, 1<<20, 1) // El primer secreto ya llena la cuota.
	if err := s.Hydrate(); err != nil {
		t.Fatal(err)
	}
	return New(s, auth.NewVerifier("local-test-only", time.Hour, dir), nil, nil, "test.invalid")
}

func createRequest(method, path, cookie, ticket, body string) *http.Request {
	r := httptest.NewRequest(method, "https://test.invalid"+path, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", "https://test.invalid")
	if cookie != "" {
		r.AddCookie(&http.Cookie{Name: auth.CookieName, Value: cookie})
	}
	if ticket != "" {
		r.Header.Set("Idempotency-Key", ticket)
	}
	return r
}

func creationResponse(t *testing.T, h http.Handler, req *http.Request, status int) string {
	t.Helper()
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	if w.Code != status || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("%s %s: got %d (%q), want %d no-store", req.Method, req.URL.Path, w.Code, w.Header().Get("Cache-Control"), status)
	}
	return w.Body.String()
}

type permission struct {
	ID, Ticket string
	RetryUntil int64
}

func permissionFor(t *testing.T, h http.Handler, cookie string) permission {
	t.Helper()
	var p permission
	resp := creationResponse(t, h, createRequest("POST", "/api/creation-tickets", cookie, "", ""), 200)
	if err := json.Unmarshal([]byte(resp), &p); err != nil || !store.ValidID(p.ID) || p.Ticket == "" || p.RetryUntil == 0 {
		t.Fatal("invalid ticket")
	}
	return p
}

func TestRetryAgainstFullStoreAndAfterRestart(t *testing.T) {
	dir := t.TempDir()
	s := creationServer(t, dir)
	h := s.Handler()
	cookie := s.verifier.Issue(auth.Identity{Sub: "alice", Email: "a@test.invalid"})
	p := permissionFor(t, h, cookie)
	path := "/api/secrets/" + p.ID
	write := func() *http.Request { return createRequest("PUT", path, cookie, p.Ticket, exampleCreation) }
	if len(s.store.List("alice")) != 0 {
		t.Fatal("a ticket alone must not create a secret")
	}
	// Simular dos envíos simultáneos y perder ambas respuestas.
	const n = 12
	responses := make(chan *httptest.ResponseRecorder, n)
	for range n {
		go func() {
			w := httptest.NewRecorder()
			h.ServeHTTP(w, write())
			responses <- w
		}()
	}
	var first string
	for i := range n {
		w := <-responses
		if i == 0 {
			first = w.Body.String()
		}
		if w.Code != 200 || w.Body.String() != first {
			t.Fatalf("retry %d differed, status %d", i, w.Code)
		}
	}
	var result struct {
		ID        string
		ExpiresAt int64
		MaxViews  int
	}
	if json.Unmarshal([]byte(first), &result) != nil || result.ID != p.ID || result.MaxViews != 2 ||
		result.ExpiresAt <= p.RetryUntil || strings.Contains(first, "ciphertext") {
		t.Fatal("invalid confirmation")
	}
	creationResponse(t, h, createRequest("POST", "/api/secrets", cookie, "", exampleCreation), 507)
	creationResponse(t, h, createRequest("GET", path, "", "", ""), 200)
	s = creationServer(t, dir)
	now := time.Now().Add(5 * time.Minute)
	s.now = func() time.Time { return now }
	h = s.Handler()
	if creationResponse(t, h, write(), 200) != first {
		t.Fatal("the retry changed the original receipt")
	}
	for _, change := range [][2]string{{"test-ciphertext", "other"}, {"test-iv", "other"}, {"2", "3"}, {"1", "24"}} {
		body := strings.ReplaceAll(exampleCreation, change[0], change[1])
		creationResponse(t, h, createRequest("PUT", path, cookie, p.Ticket, body), 409)
	}
	live := s.store.List("alice")
	if len(live) != 1 || live[0].ViewCount != 1 || live[0].ExpiresAt != result.ExpiresAt {
		t.Fatal("a retry reset a read or changed the expiry")
	}
	creationResponse(t, h, createRequest("GET", path, "", "", ""), 200)
	creationResponse(t, h, write(), 410)
	creationResponse(t, h, createRequest("GET", path, "", "", ""), 410)
	if len(s.store.List("alice")) != 0 {
		t.Fatal("burned secret resurrected")
	}
}

func TestTicketScopeAndDeadline(t *testing.T) {
	s := creationServer(t, t.TempDir())
	now := time.Now()
	s.now = func() time.Time { return now }
	h := s.Handler()
	cookie := s.verifier.Issue(auth.Identity{Sub: "alice", Email: "a@test.invalid"})
	other := s.verifier.Issue(auth.Identity{Sub: "bob", Email: "b@test.invalid"})
	creationResponse(t, h, createRequest("POST", "/api/creation-tickets", "", "", ""), 401)
	p := permissionFor(t, h, cookie)
	if p.RetryUntil != now.Add(15*time.Minute).UnixMilli() || s.verifier.Account(p.Ticket) != nil {
		t.Fatal("invalid lifetime or ticket accepted as login")
	}
	path := "/api/secrets/" + p.ID
	write := func() *http.Request { return createRequest("PUT", path, cookie, p.Ticket, exampleCreation) }
	creationResponse(t, h, createRequest("PUT", path, "", p.Ticket, exampleCreation), 401)
	creationResponse(t, h, createRequest("PUT", path, other, p.Ticket, exampleCreation), 403)
	creationResponse(t, h, createRequest("PUT", path, cookie, p.Ticket, "{}"), 400)
	creationResponse(t, h, createRequest("PUT", "/api/secrets/otherID12345", cookie, p.Ticket, exampleCreation), 403)
	for _, key := range []string{"", cookie, p.Ticket + "x", "0" + p.Ticket, strings.Repeat("a", 81)} {
		creationResponse(t, h, createRequest("PUT", path, cookie, key, exampleCreation), 403)
	}
	twice := write()
	twice.Header.Add("Idempotency-Key", p.Ticket)
	creationResponse(t, h, twice, 403)
	for _, r := range []*http.Request{write(), createRequest("POST", "/api/creation-tickets", cookie, "", "")} {
		r.Header.Set("Origin", "https://other.invalid")
		creationResponse(t, h, r, 403)
	}
	now = time.UnixMilli(p.RetryUntil)
	creationResponse(t, h, write(), 410)
	if len(s.store.List("alice"))+len(s.store.List("bob")) != 0 {
		t.Fatal("rejected ticket wrote a secret")
	}
	creationResponse(t, h, createRequest("POST", "/api/secrets", cookie, "", exampleCreation), 200)
}

func TestTicketAndLegacyPostShareLimit(t *testing.T) {
	s := creationServer(t, t.TempDir())
	h := s.Handler()
	cookie := s.verifier.Issue(auth.Identity{Sub: "alice", Email: "a@test.invalid"})
	for range 60 {
		permissionFor(t, h, cookie)
	}
	creationResponse(t, h, createRequest("POST", "/api/secrets", cookie, "", exampleCreation), 429)
	creationResponse(t, h, createRequest("POST", "/api/creation-tickets", cookie, "", ""), 429)
}
