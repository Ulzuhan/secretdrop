package httpapi

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Ulzuhan/secretdrop/internal/auth"
)

func TestLocalizedMetadata(t *testing.T) {
	s := creationServer(t, t.TempDir())
	h := s.Handler()
	session := s.verifier.Issue(auth.Identity{Sub: "a", Email: "private@demo.invalid"})
	for lang, text := range languages {
		for _, tc := range []struct{ path, page, cookie string }{
			{"/", "landing", ""}, {"/", "tool", session},
			{"/v/SECRET_ID_12", "viewer", session}, {"/not-a-page", "notfound", ""},
		} {
			t.Run(lang+"-"+tc.page, func(t *testing.T) {
				r := createRequest("GET", tc.path+"?lang="+lang+"&ref=PRIVATE_REF", tc.cookie, "", "")
				r.Host = "untrusted.invalid"
				w := httptest.NewRecorder()
				h.ServeHTTP(w, r)
				body := w.Body.String()
				head, _, _ := strings.Cut(body, "</head>")
				if w.Header().Get("Content-Language") != lang || w.Header().Get("Cache-Control") != "no-store" ||
					!strings.Contains(head, `<html lang="`+lang+`"`) || !strings.Contains(head, "<title>"+text.Pages[tc.page].Title+" · SecretDrop</title>") ||
					!strings.Contains(head, text.Pages[tc.page].Description) {
					t.Fatal("missing localized HTML")
				}
				for _, private := range []string{"SECRET_ID_12", "private@demo.invalid", "untrusted.invalid", "PRIVATE_REF", "data-secret-id="} {
					if strings.Contains(head, private) {
						t.Fatal("private or untrusted value in head")
					}
				}
				if tc.page == "landing" {
					url := s.previews("landing")[lang].URL
					if !strings.Contains(head, `rel="canonical" href="`+url+`"`) || strings.Count(head, "hreflang=") != 5 ||
						strings.Contains(head, "noindex") {
						t.Fatal("public canonical and alternatives")
					}
				} else if !strings.Contains(head, "noindex") || w.Header().Get("X-Robots-Tag") == "" ||
					strings.Contains(head, "canonical") || strings.Contains(head, "og:url") || strings.Contains(head, "hreflang") {
					t.Fatal("private metadata must not advertise URLs")
				}
				if tc.page == "notfound" && s.recursos["notfound"].JS == "" {
					return
				}
				for _, item := range []string{text.Noscript, text.Alt, text.Locale, `name="twitter:image"`, `name="twitter:description"`, `property="og:image:width" content="1200"`} {
					if !strings.Contains(body, item) {
						t.Fatalf("missing %s", item)
					}
				}
				_, raw, _ := strings.Cut(head, `id="sd-metadata"`)
				_, raw, _ = strings.Cut(raw, ">")
				raw, _, _ = strings.Cut(raw, "</script>")
				var cards map[string]preview
				if json.Unmarshal([]byte(raw), &cards) != nil || len(cards) != 4 || cards[lang] != s.previews(tc.page)[lang] {
					t.Fatal("client translations out of sync")
				}
			})
		}
	}
}

func TestLanguagePreferenceAndErrors(t *testing.T) {
	s := creationServer(t, t.TempDir())
	for _, tc := range []struct{ host, query, cookies, accept, want string }{
		{"secret.kaicorplabs.com", "?lang=fr", "kc_ui_lang=de", "es", "fr"},
		{"secret.kaicorplabs.com", "", "kc_ui_lang=es", "de", "es"},
		{"secret.kaicorplabs.com", "?lang=xx", "kc_ui_lang=de; kc_ui_lang=es", "fr-CA", "fr"},
		{"", "?lang=es&lang=de", "kc_ui_lang=es", "en;q=0.1, de-AT;q=0.85,fr;q=0", "de"},
		{"", "", "kc_ui_lang=es", "es;q=bad, fr;q=2, it, *", "en"},
	} {
		s.publicHost = tc.host
		r := createRequest("GET", "/"+tc.query, "", "", "")
		r.Header.Set("Cookie", tc.cookies)
		r.Header.Set("Accept-Language", tc.accept)
		if got := s.language(r); got != tc.want {
			t.Fatalf("language %s, expected %s", got, tc.want)
		}
		w := httptest.NewRecorder()
		s.paginaError(w, r, 500)
		if w.Code != 500 || w.Header().Get("Content-Language") != tc.want || w.Header().Get("Content-Security-Policy") == "" ||
			!strings.Contains(w.Body.String(), languages[tc.want].Pages["failure"].Description) || !strings.Contains(w.Body.String(), languages[tc.want].Home) {
			t.Fatal("localized fallback")
		}
		if tc.host == "" {
			landing := httptest.NewRecorder()
			s.portada(landing, r)
			if strings.Contains(landing.Body.String(), "og:image") || strings.Contains(landing.Body.String(), "canonical") {
				t.Fatal("self-hosted without public origin")
			}
		}
	}
}
