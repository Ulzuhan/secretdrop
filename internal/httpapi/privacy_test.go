package httpapi

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestBackupPolicyBelongsToConfiguredHost(t *testing.T) {
	t.Setenv("KAICORP_FOOTER_LINKS", "on")
	for _, host := range []string{"", "self.example", "secret.kaicorplabs.com"} {
		s := Server{publicHost: host}
		w := httptest.NewRecorder()
		r := httptest.NewRequest("GET", "https://secret.kaicorplabs.com/", nil)
		s.documento(w, r, datos{Pagina: "landing"})
		if strings.Contains(w.Body.String(), `data-hosted="kaicorp"`) != (host == "secret.kaicorplabs.com") {
			t.Fatal("la política depende del host configurado, no de la petición ni del menú")
		}
	}
}
