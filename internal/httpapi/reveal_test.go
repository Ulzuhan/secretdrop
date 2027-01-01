package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Ulzuhan/secretdrop/internal/auth"
)

func TestExplicitRevealAndLegacyLink(t *testing.T) {
	s := creationServer(t, t.TempDir())
	h := s.Handler()
	a := s.verifier.Issue(auth.Identity{Sub: "a", Email: "test@demo.invalid"})
	p := permissionFor(t, h, a)
	path := "/api/secrets/" + p.ID
	creationResponse(t, h, createRequest("PUT", path, a, p.Ticket, exampleCreation), 200)
	reveal := func() *http.Request {
		r := createRequest("POST", path+"/reveal", "", "", "")
		r.Header.Set("X-SecretDrop-Reveal", "AAAAAAAAAAAAAAAAAAAAAA")
		r.Header.Set("Sec-Fetch-Site", "same-origin")
		r.Header.Set("Sec-Fetch-Dest", "empty")
		r.Header.Set("Origin", "null")
		return r
	}

	creationResponse(t, h, createRequest("HEAD", path, "", "", ""), 405)
	creationResponse(t, h, createRequest("POST", path+"/reveal", "", "", ""), 403)
	dup := reveal()
	dup.Header.Add("X-SecretDrop-Reveal", "1")
	creationResponse(t, h, dup, 403)
	for _, entry := range [][2]string{
		{"Sec-Purpose", "prefetch;prerender"}, {"Purpose", "PREFETCH"}, {"X-Moz", "prefetch"},
		{"Sec-Fetch-Dest", "image"}, {"Sec-Fetch-Dest", "document"}, {"Sec-Fetch-Site", "cross-site"},
	} {
		for _, r := range []*http.Request{reveal(), createRequest("GET", path, "", "", "")} {
			r.Header.Set(entry[0], entry[1])
			creationResponse(t, h, r, 403)
		}
	}
	cross := reveal()
	cross.Header.Set("Origin", "https://external.invalid")
	creationResponse(t, h, cross, 403)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	creationResponse(t, h, reveal().WithContext(ctx), 408)
	for i := 0; i < 120; i++ {
		s.limiter.permitir("read:limited", 120, time.Minute)
	}
	limited := reveal()
	limited.Header.Set("X-Forwarded-For", "limited")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, limited)
	if rec.Code != 429 || rec.Header().Get("X-SecretDrop-Read") != "not-counted" {
		t.Fatal("the rate limit must not spend a read")
	}

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, reveal())
	if rec.Code != 200 || rec.Header().Get("X-SecretDrop-Read") != "counted" ||
		rec.Header().Get("Cache-Control") != "no-store" || !strings.Contains(rec.Body.String(), `"viewCount":1`) {
		t.Fatal("expected only one read after explicit reveal")
	}
	repeated := creationResponse(t, h, reveal(), 409)
	if strings.Contains(repeated, "ciphertext") || strings.Contains(rec.Body.String(), "readProofs") {
		t.Fatal("repetition or response exposes internal data")
	}
	last := creationResponse(t, h, createRequest("GET", path, "", "", ""), 200)
	if !strings.Contains(last, `"viewCount":2`) || !strings.Contains(last, `"burned":true`) {
		t.Fatal("legacy client must observe the same counter")
	}
	creationResponse(t, h, reveal(), 410)
}

func TestReceiptIsBoundToTheFinalAttempt(t *testing.T) {
	s := creationServer(t, t.TempDir())
	h := s.Handler()
	cookie := s.verifier.Issue(auth.Identity{Sub: "owner", Email: "demo@example.invalid"})
	permit := permissionFor(t, h, cookie)
	path := "/api/secrets/" + permit.ID
	creationResponse(t, h, createRequest("PUT", path, cookie, permit.Ticket, exampleCreation), 200)
	one, two := "AAAAAAAAAAAAAAAAAAAAAA", "BBBBBBBBBBBBBBBBBBBBBA"
	for _, step := range []struct {
		attempt string
		code    int
		last    string
	}{{one, 200, ""}, {one, 409, ""}, {two, 200, "1"}, {two, 409, "1"}, {one, 410, ""}} {
		req := createRequest("POST", path+"/reveal", "", "", "")
		req.Header.Set("X-SecretDrop-Reveal", step.attempt)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != step.code || rec.Header().Get("X-SecretDrop-Last") != step.last || rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("wrong receipt on %d, expected %d", rec.Code, step.code)
		}
		if step.code != 200 && strings.Contains(rec.Body.String(), "ciphertext") {
			t.Fatal("duplicate response exposed a payload")
		}
	}
}

func TestUnreadableRecordIsNotMissingAndKeepsTheOriginal(t *testing.T) {
	dir := t.TempDir()
	s := creationServer(t, dir)
	h := s.Handler()
	id := "Corrupt00001"
	folder := filepath.Join(dir, id)
	if err := os.Mkdir(folder, 0700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(folder, "meta.json")
	broken := []byte(`{"ciphertext":"synthetic`)
	if err := os.WriteFile(file, broken, 0600); err != nil {
		t.Fatal(err)
	}
	req := createRequest("POST", "/api/secrets/"+id+"/reveal", "", "", "")
	req.Header.Set("X-SecretDrop-Reveal", "AAAAAAAAAAAAAAAAAAAAAA")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusServiceUnavailable || rec.Header().Get("X-SecretDrop-Read") != "" ||
		rec.Header().Get("X-SecretDrop-Last") != "" || rec.Header().Get("Cache-Control") != "no-store" ||
		strings.Contains(rec.Body.String(), "synthetic") {
		t.Fatalf("incorrect response for an unreadable record: %d", rec.Code)
	}
	if got, err := os.ReadFile(file); err != nil || string(got) != string(broken) {
		t.Fatal("modified unreadable record")
	}
}
