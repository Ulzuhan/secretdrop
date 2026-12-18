package web

import (
	"bytes"
	"compress/gzip"
	"io"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

func TestEntryGraph(t *testing.T) {
	m := map[string]entrada{
		"common":         {File: "common.js", CSS: []string{"base.css"}},
		"reader":         {File: "reader.js", Imports: []string{"common"}, CSS: []string{"base.css", "read.css"}},
		"src/main.tsx":   {File: "landing.js", IsEntry: true, Imports: []string{"common"}},
		"src/tool.tsx":   {File: "tool.js", IsEntry: true, Imports: []string{"reader"}, CSS: []string{"tool.css"}},
		"src/viewer.tsx": {File: "viewer.js", IsEntry: true, Imports: []string{"common", "reader"}, CSS: []string{"viewer.css"}},
	}
	v, err := resolver(m)
	if err != nil || v["notfound"].JS != "/landing.js" || v["tool"].JS != "/tool.js" || v["viewer"].JS != "/viewer.js" ||
		!slices.Equal(v["viewer"].CSS, []string{"/base.css", "/read.css", "/viewer.css"}) ||
		!slices.Equal(v["viewer"].Preload, []string{"/common.js", "/reader.js"}) || len(v["landing"].Preload) != 1 {
		t.Fatal("wrong screen or dependency order")
	}
	delete(m, "reader")
	if _, err := resolver(m); err == nil {
		t.Fatal("missing preload dependency")
	}
}

func TestEncodingNegotiation(t *testing.T) {
	for input, want := range map[string]bool{"": false, "gzip": true, "br, GZip; q=0.8": true, "gzip;q=0, br": false, "gzip;q=NaN": false, "xgzip": false, "br": false} {
		if aceptaGzip([]string{input}) != want {
			t.Fatalf("bad negotiation %q", input)
		}
	}
}

func TestEmbeddedVariants(t *testing.T) {
	built, err := Cargar()
	if err != nil {
		t.Fatal(err)
	}
	if len(built) == 0 {
		t.Skip("build web assets first")
	}
	h, err := Handler()
	if err != nil {
		t.Fatal(err)
	}
	for _, page := range built {
		files := append([]string{page.JS}, page.CSS...)
		for _, name := range append(files, page.Preload...) {
			get := func(encoding string) *httptest.ResponseRecorder {
				r := httptest.NewRequest("GET", name, nil)
				r.Header.Set("Accept-Encoding", encoding)
				w := httptest.NewRecorder()
				h.ServeHTTP(w, r)
				if w.Code != 200 || w.Header().Get("Vary") != "Accept-Encoding" || !strings.Contains(w.Header().Get("Cache-Control"), "immutable") {
					t.Fatalf("invalid asset %s", name)
				}
				return w
			}
			raw, compressed := get("gzip;q=0"), get("gzip, deflate, br")
			if raw.Header().Get("Content-Encoding") != "" || compressed.Header().Get("Content-Encoding") != "gzip" ||
				raw.Header().Get("Content-Type") != compressed.Header().Get("Content-Type") || compressed.Body.Len() >= raw.Body.Len() {
				t.Fatalf("invalid content negotiation %s", name)
			}
			z, err := gzip.NewReader(compressed.Body)
			if err != nil {
				t.Fatal(err)
			}
			decoded, err := io.ReadAll(z)
			if err != nil || !bytes.Equal(decoded, raw.Body.Bytes()) {
				t.Fatal("altered bundle")
			}
			z.Close()
		}
	}
}
