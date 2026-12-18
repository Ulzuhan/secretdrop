package httpapi

import (
	"crypto/hmac"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/Ulzuhan/secretdrop/internal/auth"
	"github.com/Ulzuhan/secretdrop/internal/store"
)

const panelHeader = "X-SecretDrop-Panel"

func (s *Server) panelID(r *http.Request) string {
	cookie, err := r.Cookie(auth.CookieName)
	if err != nil {
		return ""
	}
	return s.verifier.PanelID(cookie.Value)
}

// Si cambia la cuenta en otra pestaña, el panel anterior no debe mezclar las
// sesiones. Los clientes de la API original pueden omitir esta cabecera.
func (s *Server) samePanel(r *http.Request) bool {
	values := r.Header.Values(panelHeader)
	if len(values) == 0 {
		return !strings.HasPrefix(r.URL.Path, "/api/account/")
	}
	return len(values) == 1 && values[0] != "" && hmac.Equal([]byte(values[0]), []byte(s.panelID(r)))
}

func (s *Server) panel(w http.ResponseWriter, r *http.Request) {
	account := s.exigirCuenta(w, r)
	if account == nil {
		return
	}
	links := s.store.Panel(account.Sub)
	escribirJSON(w, http.StatusOK, map[string]any{"secrets": links, "now": s.now().UnixMilli()})
}

func (s *Server) revocar(w http.ResponseWriter, r *http.Request) {
	if !s.mismoOrigen(r) || len(r.Header.Values("Origin")) > 1 {
		escribirJSON(w, http.StatusForbidden, map[string]any{"error": "Forbidden"})
		return
	}
	account := s.exigirCuenta(w, r)
	if account == nil || s.limitar(w, r, "revoke:", 180, time.Hour) {
		return
	}
	item, err := s.store.Revoke(account.Sub, r.PathValue("id"))
	switch {
	case errors.Is(err, store.ErrNotFound):
		escribirJSON(w, http.StatusNotFound, map[string]any{"error": "Link unavailable"})
	case errors.Is(err, store.ErrExpired), errors.Is(err, store.ErrBurned):
		escribirJSON(w, http.StatusGone, map[string]any{"error": "Link already closed"})
	case err != nil:
		escribirJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "Could not revoke link"})
	default:
		escribirJSON(w, http.StatusOK, map[string]any{"secret": item})
	}
}
