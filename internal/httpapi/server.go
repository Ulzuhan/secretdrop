// Package httpapi sirve la API de secretos con la biblioteca estándar. Los
// cuerpos de error y los códigos son los mismos que en Node porque las suites
// los comprueban uno a uno: cambiar un texto aquí es cambiar el contrato.
package httpapi

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"encoding/xml"
	"errors"
	"html/template"
	"io"
	"log"
	"math"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/Ulzuhan/secretdrop/internal/auth"
	"github.com/Ulzuhan/secretdrop/internal/sessioncheck"
	"github.com/Ulzuhan/secretdrop/internal/store"
	"github.com/Ulzuhan/secretdrop/internal/web"
)

const (
	maxCiphertext = 256 * 1024
	maxIV         = 256
	// El cuerpo se lee acotado: esta ruta acepta hasta 256 KiB de criptograma,
	// y por encima de eso no hay nada legítimo que leer.
	maxCuerpo = maxCiphertext + 8*1024
)

type Server struct {
	SessionCheck *sessioncheck.Client
	store        *store.Store
	verifier     *auth.Verifier
	discovery    *auth.Discovery
	oidc         *auth.OidcConfig
	backchannel  *auth.Backchannel
	limiter      *limiter
	recursos     web.Recursos
	publicHost   string
	now          func() time.Time
}

func New(s *store.Store, v *auth.Verifier, oidc *auth.OidcConfig, d *auth.Discovery, publicHost string) *Server {
	recursos, err := web.Cargar()
	if err != nil {
		// Un manifiesto ilegible no puede pasar por «no hay interfaz»: eso
		// serviría un documento sin script y sin decir por qué.
		panic("no se pudo leer el manifiesto de la interfaz: " + err.Error())
	}
	srv := &Server{store: s, verifier: v, oidc: oidc, discovery: d,
		limiter: newLimiter(), recursos: recursos, publicHost: publicHost, now: time.Now}
	// Sin configuración de identidad no hay forma de entrar, y tampoco aviso de
	// cierre que atender: la ruta responde 404 en vez de fingir que existe.
	if oidc != nil {
		srv.backchannel = auth.NewBackchannel(oidc, d, v)
	}
	return srv
}

func escribirJSON(w http.ResponseWriter, estado int, cuerpo any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(estado)
	_ = json.NewEncoder(w).Encode(cuerpo)
}

func (s *Server) cuenta(r *http.Request) (*auth.Account, error) {
	c, err := r.Cookie(auth.CookieName)
	if err != nil {
		return nil, nil
	}
	a, err := s.verifier.CheckAccount(c.Value)
	if err != nil || a == nil {
		return nil, err
	}
	active, err := s.SessionCheck.CheckCookie(r.Context(), a.Sub, c.Value)
	if err != nil || !active {
		return nil, err
	}
	return a, nil
}

// exigirCuenta devuelve nil y responde 401 si no hay sesión.
func (s *Server) exigirCuenta(w http.ResponseWriter, r *http.Request) *auth.Account {
	cuenta, err := s.cuenta(r)
	if err != nil {
		// El panel descarta los alias de una sesión perdida al recibir 401.
		w.Header().Set("Retry-After", "2")
		escribirJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "Session verification unavailable"})
		return nil
	}
	if cuenta == nil || !s.samePanel(r) {
		escribirJSON(w, http.StatusUnauthorized, map[string]any{"error": "Sign in to use this"})
		return nil
	}
	return cuenta
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/account/secrets", s.panel)
	mux.HandleFunc("POST /api/account/secrets/{id}/revoke", s.revocar)
	mux.HandleFunc("GET /api/secrets", s.listar)
	mux.HandleFunc("POST /api/secrets", s.crear)
	mux.HandleFunc("POST /api/creation-tickets", s.ticketCreacion)
	mux.HandleFunc("PUT /api/secrets/{id}", s.crear)
	// GET queda para clientes anteriores. El visor nuevo usa una operación
	// explícita por intento, incluso en reenvíos de transporte.
	mux.HandleFunc("GET /api/secrets/{id}", s.consumir)
	mux.HandleFunc("POST /api/secrets/{id}/reveal", s.consumir)
	mux.HandleFunc("POST /api/cleanup", s.limpiar)
	mux.HandleFunc("GET /api/auth/login", s.login)
	mux.HandleFunc("GET /api/auth/callback", s.callback)
	mux.HandleFunc("POST /api/auth/logout", s.logout)
	mux.HandleFunc("POST /api/auth/backchannel-logout", s.backchannelLogout)
	mux.HandleFunc("GET /api/health", s.salud)
	mux.HandleFunc("GET /v/{id}", s.visor)
	mux.HandleFunc("GET /robots.txt", s.robots)
	mux.HandleFunc("GET /sitemap.xml", s.sitemap)
	// El logo del pie y la imagen de OpenGraph. Next los servía desde `public/`;
	// aquí van embebidos, y sin estas rutas daban 404 sin que fallara nada más
	// que el aspecto de la página y la vista previa de los enlaces.
	if nombres, publicos, err := web.Publicos(); err == nil {
		for _, nombre := range nombres {
			mux.Handle("GET "+nombre, publicos)
		}
	}
	if recursos, err := web.Handler(); err == nil {
		mux.Handle("GET /assets/", recursos)
	}
	mux.HandleFunc("GET /", s.portada)
	// Las cabeceras van en una sola capa: si cada manejador pusiera las suyas,
	// la que se olvidara no fallaría ninguna prueba hasta que alguien mirara.
	return conCabeceras(s.conRecuperacion(mux))
}

func (s *Server) conRecuperacion(siguiente http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if rec := recover(); rec != nil {
				log.Printf("panic en %s %s: %v", r.Method, r.URL.Path, rec)
				if strings.HasPrefix(r.URL.Path, "/api/") {
					escribirJSON(w, http.StatusInternalServerError, map[string]any{"error": "Internal server error"})
					return
				}
				s.paginaError(w, r, http.StatusInternalServerError)
			}
		}()
		siguiente.ServeHTTP(w, r)
	})
}

// Las mismas que declaraba `next.config.ts`, en todas las respuestas.
func conCabeceras(siguiente http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Frame-Options", "DENY")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()")
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("Strict-Transport-Security", "max-age=31536000")
		siguiente.ServeHTTP(w, r)
	})
}

// csp devuelve la política y el nonce de ESTA respuesta. Va sólo en el HTML,
// como el middleware de Next, que excluye /api de su matcher.
//
// Sin `unsafe-eval`: en desarrollo Next lo añadía, y aquí no hay desarrollo que
// valga —el binario que se prueba es el que se despliega—.
func sessionURL() string {
	raw := strings.TrimSpace(os.Getenv("SECRETDROP_ACCOUNT_SESSION_URL"))
	if raw == "" {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil || u.User != nil || u.Host == "" {
		return ""
	}
	h := strings.ToLower(u.Hostname())
	loopback := h == "127.0.0.1" || h == "localhost" || h == "::1"
	if u.Scheme != "https" && !(loopback && u.Scheme == "http") {
		return ""
	}
	return u.String()
}

func sessionOrigin(raw string) string {
	if raw == "" {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return ""
	}
	return u.Scheme + "://" + u.Host
}

func csp(extraConnect string) (string, string) {
	crudo := make([]byte, 16)
	if _, err := rand.Read(crudo); err != nil {
		return "", ""
	}
	nonce := base64.StdEncoding.EncodeToString(crudo)
	connectSrc := "connect-src 'self'"
	if extraConnect != "" {
		connectSrc += " " + extraConnect
	}
	return strings.Join([]string{
		"default-src 'self'",
		"script-src 'self' 'nonce-" + nonce + "' 'strict-dynamic'",
		"style-src 'self' 'unsafe-inline'",
		"img-src 'self' data:",
		"font-src 'self'",
		connectSrc,
		"object-src 'none'",
		"base-uri 'none'",
		"form-action 'self'",
		"frame-ancestors 'none'",
	}, "; "), nonce
}

func (s *Server) html(w http.ResponseWriter, estado int) string {
	extra := ""
	if s.oidc != nil {
		extra = sessionOrigin(sessionURL())
	}
	politica, nonce := csp(extra)
	h := w.Header()
	h.Set("Content-Type", "text/html; charset=utf-8")
	h.Set("Cache-Control", "no-store")
	if politica != "" {
		h.Set("Content-Security-Policy", politica)
	}
	w.WriteHeader(estado)
	return nonce
}

// salud no consume nada ni enseña configuración: sólo dice que se está en pie.
// En Node esto se hacía pidiendo un id de secreto inventado y esperando un 404.
func (s *Server) salud(w http.ResponseWriter, r *http.Request) {
	escribirJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// portada: el documento entero. La sesión la decide el servidor, que es quien
// tiene la cookie; el navegador no puede deducir «hay sesión» por su cuenta sin
// inventarse una respuesta que sólo el servidor puede dar.
//
// El enlace de alta sale del ENTORNO y de ninguna constante. Estuvo escrito a
// fuego apuntando al proveedor de quien escribió esto, en un repositorio con
// licencia MIT: cualquiera que lo desplegara le ponía a sus visitantes un botón
// de alta hacia el proveedor de un desconocido. Sin variable no hay botón.
func (s *Server) portada(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			escribirJSON(w, http.StatusNotFound, map[string]any{"error": "Not found"})
			return
		}
		if s.recursos["notfound"].JS != "" {
			s.documentoConEstado(w, r, http.StatusNotFound, datos{
				Pagina:  "notfound",
				NoIndex: true,
			})
			return
		}
		s.paginaError(w, r, http.StatusNotFound)
		return
	}
	cuenta, err := s.cuenta(r)
	if err != nil {
		if errors.Is(err, sessioncheck.ErrUnavailable) {
			sessioncheck.RetryPage(w, r, "SecretDrop")
		} else {
			// Una incidencia en el registro local conserva su página de error.
			s.paginaError(w, r, http.StatusServiceUnavailable)
		}
		return
	}
	if r.URL.Query().Get("sso") == "1" {
		if cuenta != nil {
			http.Redirect(w, r, "/", http.StatusFound)
			return
		}
		if s.oidc != nil {
			http.Redirect(w, r, "/api/auth/login", http.StatusFound)
			return
		}
	}
	pantalla, correo, panelID := "landing", "", ""
	if cuenta != nil {
		pantalla, correo, panelID = "tool", cuenta.Email, s.panelID(r)
	}
	s.documento(w, r, datos{
		Pagina: pantalla, Email: correo, PanelID: panelID, NoIndex: cuenta != nil,
	})
}

var plantillaError = template.Must(template.New("error").Parse(`<!doctype html><html lang="{{.Lang}}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>{{.Title}} · SecretDrop</title><meta name="description" content="{{.Description}}">
<style>body{box-sizing:border-box;margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0c11;color:#e6e8ef;font:400 16px/1.6 system-ui,sans-serif;padding:2rem}main{max-width:30rem;text-align:center;border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:2rem;background:#12141d}p.k{margin:0 0 .5rem;font:500 12px/1 ui-monospace,monospace;letter-spacing:.14em;text-transform:uppercase;color:#949bb0}h1{margin:0 0 .75rem;font-size:1.5rem}p{margin:0 0 1.4rem;color:#949bb0}a{display:inline-block;padding:.55rem 1rem;border-radius:10px;background:#c4adff;color:#150c30;font-weight:600;text-decoration:none}</style>
</head><body><main><p class="k">{{.Code}}</p><h1>{{.Title}}</h1><p>{{.Description}}</p><a href="/">{{.Home}}</a></main></body></html>`))

func (s *Server) paginaError(w http.ResponseWriter, r *http.Request, estado int) {
	lang := s.languageHeaders(w, r, true)
	s.html(w, estado)
	page := "failure"
	if estado == http.StatusNotFound {
		page = "notfound"
	}
	text := languages[lang]
	_ = plantillaError.Execute(w, struct {
		copyPage
		Lang, Home string
		Code       int
	}{text.Pages[page], lang, text.Home, estado})
}

// visor: la pantalla que descifra. **No lee ni consume el almacén.** El consumo
// es el POST explícito del visor a /api/secrets/<id>/reveal. Sin clave en el
// fragmento no llega a hacerla. Renderizar aquí convertiría abrir un enlace
// —o que lo abriera un previsualizador de mensajería— en gastar el secreto.
//
// `noindex` va en el documento: un enlace de un solo uso no se indexa. Y el id
// se valida aquí, para que el visor no tenga que volver a fiarse de la URL.
func (s *Server) visor(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !store.ValidID(id) {
		id = ""
	}
	s.documento(w, r, datos{
		Pagina: "viewer", SecretID: id, NoIndex: true,
	})
}

// robots y sitemap salen byte a byte como los de Next, incluida la línea en
// blanco y el `Cache-Control`. No es purismo: son ficheros que lee un rastreador
// externo, y el día del cambio de implementación no puede variar lo que ve.
//
// Lo que había aquí no coincidía: decía `Allow: /$` en vez de `Allow: /`, no
// prohibía `/api/` y, con host público, le faltaban las líneas `Host` y
// `Sitemap` — así que el sitemap quedaba sin anunciar. Y `/sitemap.xml` no
// existía: daba 404.
//
// `/v/` se prohíbe porque el identificador de esas URL ES la credencial y
// permite solicitar el criptograma al servidor.
func (s *Server) robots(w http.ResponseWriter, r *http.Request) {
	cuerpo := "User-Agent: *\nAllow: /\nDisallow: /v/\nDisallow: /api/\n\n"
	if base := s.canonica("/"); base != "" {
		origen := strings.TrimSuffix(base, "/")
		cuerpo += "Host: " + origen + "\nSitemap: " + origen + "/sitemap.xml\n"
	}
	s.texto(w, "text/plain", cuerpo)
}

// sitemap: sólo la portada. Todo lo demás es o un secreto —cuya URL es su
// propia credencial— o una ruta de API. Sin host público no hay origen absoluto
// que escribir, así que sale vacío en vez de salir mal.
func (s *Server) sitemap(w http.ResponseWriter, r *http.Request) {
	cuerpo := "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
		"<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n"
	if base := s.canonica("/"); base != "" {
		// El host viene del entorno y acaba dentro de un documento XML: se
		// escapa, que es lo que hace Next, y no se concatena a pelo.
		var loc bytes.Buffer
		_ = xml.EscapeText(&loc, []byte(base))
		cuerpo += "<url>\n<loc>" + loc.String() + "</loc>\n" +
			"<changefreq>monthly</changefreq>\n<priority>1</priority>\n</url>\n"
	}
	s.texto(w, "application/xml", cuerpo+"</urlset>\n")
}

func (s *Server) texto(w http.ResponseWriter, tipo, cuerpo string) {
	h := w.Header()
	h.Set("Content-Type", tipo)
	h.Set("Cache-Control", "public, max-age=0, must-revalidate")
	_, _ = io.WriteString(w, cuerpo)
}

func (s *Server) canonica(ruta string) string {
	if s.publicHost == "" {
		return ""
	}
	return "https://" + s.publicHost + ruta
}

type datos struct {
	Pagina, Email, SecretID, PanelID       string
	Lang, Noscript                         string
	Card                                   preview
	Choices                                map[string]preview
	NoIndex                                bool
	Nonce, JS, Alta, CuentaURL, SessionURL string
	Footer, Hosted                         bool
	CSS, Preload                           []string
}

func (s *Server) documento(w http.ResponseWriter, r *http.Request, d datos) {
	s.documentoConEstado(w, r, http.StatusOK, d)
}

func (s *Server) documentoConEstado(w http.ResponseWriter, r *http.Request, estado int, d datos) {
	d.Lang = s.languageHeaders(w, r, d.NoIndex)
	d.Noscript = languages[d.Lang].Noscript
	d.Choices = s.previews(d.Pagina)
	d.Card = d.Choices[d.Lang]
	d.Nonce = s.html(w, estado)
	p := s.recursos[d.Pagina]
	d.JS, d.CSS, d.Preload = p.JS, p.CSS, p.Preload
	d.Alta = os.Getenv("SECRETDROP_ENROLL_URL")
	d.CuentaURL = os.Getenv("SECRETDROP_ACCOUNT_URL")
	if s.oidc != nil {
		d.SessionURL = sessionURL()
	}
	// El pie común enseña los enlaces al resto de servicios sólo si el
	// despliegue los pide. En Next lo leía el propio componente, que allí es de
	// servidor; aquí el componente corre en el navegador y no tiene entorno, así
	// que la decisión la toma el servidor y viaja como atributo.
	// La política de copias de KaiCorp solo corresponde al servicio alojado.
	d.Hosted = s.publicHost == "secret.kaicorplabs.com"
	d.Footer = strings.TrimSpace(os.Getenv("KAICORP_FOOTER_LINKS")) != ""
	_ = plantilla.Execute(w, d)
}

// html/template y no concatenación: escapa por contexto, así que ni una
// variable de entorno rara ni un id pueden salirse de su atributo.
var plantilla = template.Must(template.New("doc").Parse(
	`<!doctype html><html lang="{{.Lang}}" data-kc-host="secretdrop"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<script nonce="{{.Nonce}}">(function(){try{var s=localStorage.getItem("color-scheme");if(s==="light"||s==="dark"){var m=document.querySelector('meta[name="color-scheme"]');if(m)m.content=s;}}catch(_){}})();</script>
<meta name="theme-color" content="#f8fafc" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0b0c11" media="(prefers-color-scheme: dark)">
<title>{{.Card.Title}}</title>
<meta name="description" content="{{.Card.Description}}">
{{if .NoIndex}}<meta name="robots" content="noindex, nofollow">{{end}}
{{if .Card.URL}}<link rel="canonical" href="{{.Card.URL}}">
<meta property="og:url" content="{{.Card.URL}}">
{{range $lang, $card := .Choices}}<link rel="alternate" hreflang="{{$lang}}" href="{{$card.URL}}">
{{end}}<link rel="alternate" hreflang="x-default" href="{{.Choices.en.URL}}">
{{end}}<meta property="og:title" content="{{.Card.Title}}">
<meta property="og:description" content="{{.Card.Description}}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="SecretDrop">
<meta property="og:locale" content="{{.Card.Locale}}">
<meta name="twitter:title" content="{{.Card.Title}}">
<meta name="twitter:description" content="{{.Card.Description}}">
{{if .Card.Image}}<meta property="og:image" content="{{.Card.Image}}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="{{.Card.Alt}}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="{{.Card.Image}}">
<meta name="twitter:image:alt" content="{{.Card.Alt}}">
{{else}}<meta name="twitter:card" content="summary">
{{end}}<script id="sd-metadata" type="application/json" nonce="{{.Nonce}}">{{.Choices}}</script>
{{range .Preload}}<link rel="modulepreload" nonce="{{$.Nonce}}" href="{{.}}">
{{end}}{{range .CSS}}<link rel="stylesheet" href="{{.}}">
{{end}}</head>
<body>
<noscript><p style="margin:2rem;font:16px/1.5 system-ui,sans-serif;color:CanvasText;background:Canvas">{{.Noscript}}</p></noscript>
<div id="app" data-page="{{.Pagina}}"{{if .Email}} data-email="{{.Email}}"{{end}}{{if .PanelID}} data-panel-id="{{.PanelID}}"{{end}}{{if .SecretID}} data-secret-id="{{.SecretID}}"{{end}}{{if .Alta}} data-enroll-url="{{.Alta}}"{{end}}{{if .CuentaURL}} data-account-url="{{.CuentaURL}}"{{end}}{{if .SessionURL}} data-session-url="{{.SessionURL}}"{{end}}{{if .Footer}} data-footer-links="on"{{end}}{{if .Hosted}} data-hosted="kaicorp"{{end}}></div>
{{if .JS}}<script type="module" nonce="{{.Nonce}}" src="{{.JS}}"></script>{{end}}
</body></html>
`))

func (s *Server) listar(w http.ResponseWriter, r *http.Request) {
	cuenta := s.exigirCuenta(w, r)
	if cuenta == nil {
		return
	}
	vivos := s.store.List(cuenta.Sub)
	lista := make([]map[string]any, 0, len(vivos))
	for _, m := range vivos {
		lista = append(lista, map[string]any{
			"id": m.ID, "expiresAt": m.ExpiresAt, "maxViews": m.MaxViews,
			"viewCount": m.ViewCount, "createdAt": m.CreatedAt,
		})
	}
	escribirJSON(w, http.StatusOK, map[string]any{"secrets": lista})
}

// enRango replica el de Node: sólo un número sirve; cualquier otra cosa cae al
// valor por omisión. Con `Math.max` a secas, un `ttlHours: "foo"` daba NaN y
// `expiresAt` quedaba en NaN — y como `NaN < ahora` es siempre falso, el
// secreto no caducaba nunca.
func enRango(valor any, min, max, porDefecto float64) int64 {
	n, ok := valor.(float64)
	if !ok || math.IsNaN(n) || math.IsInf(n, 0) {
		return int64(porDefecto)
	}
	n = math.Floor(n)
	return int64(math.Min(math.Max(n, min), max))
}

// tipoJSON replica /^application\/json\s*(;|$)/i sobre la cabecera recortada.
func tipoJSON(tipo string) bool {
	t := strings.ToLower(strings.TrimSpace(tipo))
	if !strings.HasPrefix(t, "application/json") {
		return false
	}
	resto := strings.TrimLeft(t[len("application/json"):], " \t")
	return resto == "" || strings.HasPrefix(resto, ";")
}

const retryWindow = 15 * time.Minute

// El permiso no reserva espacio ni recibe texto o clave. Su emisión comparte
// el límite del POST original. Una respuesta perdida aquí no deja mensajes.
func (s *Server) ticketCreacion(w http.ResponseWriter, r *http.Request) {
	if !s.mismoOrigen(r) {
		escribirJSON(w, http.StatusForbidden, map[string]any{"error": "Forbidden"})
		return
	}
	if s.limitar(w, r, "create:", 60, time.Hour) {
		return
	}
	cuenta := s.exigirCuenta(w, r)
	if cuenta == nil {
		return
	}
	id, err := store.NewID()
	if err != nil {
		escribirJSON(w, http.StatusInternalServerError, map[string]any{"error": "Failed to issue ticket"})
		return
	}
	until := s.now().Add(retryWindow).UnixMilli()
	escribirJSON(w, http.StatusOK, map[string]any{
		"id": id, "ticket": s.verifier.CreationTicket(cuenta.Sub, id, until), "retryUntil": until,
	})
}

func (s *Server) crear(w http.ResponseWriter, r *http.Request) {
	retryable := r.Method == http.MethodPut
	if retryable {
		if !s.mismoOrigen(r) {
			escribirJSON(w, http.StatusForbidden, map[string]any{"error": "Forbidden"})
			return
		}
		if s.limitar(w, r, "write:", 180, time.Hour) {
			return
		}
	} else if s.limitar(w, r, "create:", 60, time.Hour) {
		return
	}
	cuenta := s.exigirCuenta(w, r)
	if cuenta == nil {
		return
	}
	id := r.PathValue("id")
	var until int64
	if retryable {
		var ok bool
		until, ok = s.verifier.CreationDeadline(cuenta.Sub, id, r.Header.Get("Idempotency-Key"))
		if !ok || !store.ValidID(id) || len(r.Header.Values("Idempotency-Key")) != 1 {
			escribirJSON(w, http.StatusForbidden, map[string]any{"error": "Invalid creation ticket"})
			return
		}
		now := s.now()
		if until <= now.UnixMilli() || until > now.Add(retryWindow).UnixMilli() {
			escribirJSON(w, http.StatusGone, map[string]any{"error": "Creation ticket expired"})
			return
		}
	}
	crudo, err := io.ReadAll(io.LimitReader(r.Body, maxCuerpo+1))
	if err != nil || len(crudo) > maxCuerpo {
		escribirJSON(w, http.StatusRequestEntityTooLarge, map[string]any{"error": "Secret too large"})
		return
	}
	// Se exige `application/json`, y no es formalismo. Los servicios de este
	// dominio son el MISMO sitio para el navegador, así que la cookie viaja en
	// una petición lanzada desde cualquiera de ellos. El navegador sólo deja
	// salir sin preguntar si el tipo es `text/plain`, `multipart/form-data` o
	// el de un formulario; con `application/json` está obligado a preguntar, y
	// esa pregunta aquí no se contesta.
	if !tipoJSON(r.Header.Get("content-type")) {
		escribirJSON(w, http.StatusBadRequest, map[string]any{"error": "Malformed request body"})
		return
	}
	// Un objeto, y sólo un objeto: `null` es JSON válido y una lista también,
	// y las dos dejaban los campos en nada sin decir por qué.
	var cuerpo map[string]any
	if len(crudo) == 0 || json.Unmarshal(crudo, &cuerpo) != nil || cuerpo == nil {
		escribirJSON(w, http.StatusBadRequest, map[string]any{"error": "Malformed request body"})
		return
	}
	ciphertext, okC := cuerpo["ciphertext"].(string)
	iv, okI := cuerpo["iv"].(string)
	if !okC || !okI || ciphertext == "" || iv == "" {
		escribirJSON(w, http.StatusBadRequest, map[string]any{"error": "Missing ciphertext or iv"})
		return
	}
	// La longitud se mide como la mide JavaScript —unidades UTF-16— porque el
	// tope está escrito contra `string.length`, no contra bytes.
	if len([]rune(ciphertext)) > maxCiphertext || len([]rune(iv)) > maxIV {
		escribirJSON(w, http.StatusRequestEntityTooLarge, map[string]any{"error": "Secret too large"})
		return
	}
	ttl := enRango(cuerpo["ttlHours"], 1, 168, 24)
	vistas := enRango(cuerpo["maxViews"], 1, 10, 1)

	ahora := s.now().UnixMilli()
	if !retryable {
		id, err = store.NewID()
		if err != nil {
			escribirJSON(w, http.StatusInternalServerError, map[string]any{"error": "Failed to create secret"})
			return
		}
	}
	meta := store.Meta{
		ID: id, Ciphertext: ciphertext, IV: iv, Owner: cuenta.Sub,
		ExpiresAt: ahora + ttl*3600_000, MaxViews: int(vistas), ViewCount: 0,
		CreatedAt: ahora, Burned: false,
	}
	if retryable {
		meta, err = s.store.CreateOnce(meta, until)
	} else {
		err = s.store.Create(meta)
	}
	switch {
	case errors.Is(err, store.ErrConflict):
		escribirJSON(w, http.StatusConflict, map[string]any{"error": "Creation request changed"})
	case errors.Is(err, store.ErrExpired), errors.Is(err, store.ErrBurned):
		escribirJSON(w, http.StatusGone, map[string]any{"error": "Creation no longer available"})
	case errors.Is(err, store.ErrQuota):
		escribirJSON(w, http.StatusInsufficientStorage, map[string]any{"error": "Secret store is full"})
	case err != nil:
		escribirJSON(w, http.StatusInternalServerError, map[string]any{"error": "Failed to create secret"})
	default:
		escribirJSON(w, http.StatusOK, map[string]any{
			"id": meta.ID, "expiresAt": meta.ExpiresAt, "maxViews": meta.MaxViews,
		})
	}
}

// Un formulario o una navegación no pueden solicitar una revelación. Con
// no-referrer los navegadores pueden mandar Origin: null. En ese caso sigue
// siendo obligatoria la cabecera explícita, sin habilitar CORS.
func (s *Server) lecturaExplicita(r *http.Request) bool {
	for _, name := range []string{"Sec-Purpose", "Purpose", "X-Moz"} {
		for _, value := range r.Header.Values(name) {
			v := strings.ToLower(value)
			if strings.Contains(v, "prefetch") || strings.Contains(v, "prerender") {
				return false
			}
		}
	}
	if dest := r.Header.Get("Sec-Fetch-Dest"); dest != "" && dest != "empty" {
		return false
	}
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" {
		return false
	}
	if r.Method == http.MethodGet {
		return true
	}
	marker := r.Header.Values("X-SecretDrop-Reveal")
	if len(marker) != 1 || len(marker[0]) != 22 {
		return false
	}
	raw, err := base64.RawURLEncoding.Strict().DecodeString(marker[0])
	return err == nil && len(raw) == 16 &&
		(r.Header.Get("Origin") == "null" || s.mismoOrigen(r))
}

func (s *Server) consumir(w http.ResponseWriter, r *http.Request) {
	// ServeMux también dirige HEAD al manejador de GET.
	if r.Method == http.MethodHead {
		w.Header().Set("Allow", "GET, PUT")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	if !s.lecturaExplicita(r) {
		escribirJSON(w, http.StatusForbidden, map[string]any{"error": "Explicit read required"})
		return
	}
	w.Header().Set("X-SecretDrop-Read", "not-counted")
	if s.limitar(w, r, "read:", 120, time.Minute) {
		return
	}
	if r.Context().Err() != nil {
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusRequestTimeout)
		return
	}
	w.Header().Del("X-SecretDrop-Read")
	// Leer NO pide cuenta: quien recibe el enlace no tiene por qué tenerla.
	id := r.PathValue("id")
	var attempt string
	if r.Method == http.MethodPost {
		attempt = r.Header.Get("X-SecretDrop-Reveal")
	}
	meta, err := s.store.ConsumeOnce(id, attempt)
	switch {
	case errors.Is(err, store.ErrReplay):
		// Sólo se informa al mismo intento, sin reenviar el contenido.
		if errors.Is(err, store.ErrFinalReplay) {
			w.Header().Set("X-SecretDrop-Last", "1")
		}
		w.Header().Set("X-SecretDrop-Read", "counted")
		escribirJSON(w, http.StatusConflict, map[string]any{"error": "Read already counted"})
	case errors.Is(err, store.ErrNotFound):
		escribirJSON(w, http.StatusNotFound, map[string]any{"error": "Secret not found"})
	case errors.Is(err, store.ErrExpired):
		escribirJSON(w, http.StatusGone, map[string]any{"error": "Secret expired"})
	case errors.Is(err, store.ErrBurned):
		escribirJSON(w, http.StatusGone, map[string]any{"error": "Secret already burned"})
	case err != nil:
		escribirJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "Secret could not be consumed safely"})
	default:
		// La última lectura debe poder identificarse aunque se corte el cuerpo.
		if meta.Burned && attempt != "" {
			w.Header().Set("X-SecretDrop-Last", "1")
		}
		w.Header().Set("X-SecretDrop-Read", "counted")
		escribirJSON(w, http.StatusOK, map[string]any{
			"id": meta.ID, "ciphertext": meta.Ciphertext, "iv": meta.IV,
			"expiresAt": meta.ExpiresAt, "maxViews": meta.MaxViews,
			"viewCount": meta.ViewCount, "burned": meta.Burned,
		})
	}
}

func (s *Server) limpiar(w http.ResponseWriter, r *http.Request) {
	if !s.mismoOrigen(r) {
		escribirJSON(w, http.StatusForbidden, map[string]any{"error": "Cross-origin request refused"})
		return
	}
	if s.exigirCuenta(w, r) == nil {
		return
	}
	escribirJSON(w, http.StatusOK, map[string]any{
		"deleted": s.store.CleanupExpired(), "timestamp": s.now().UnixMilli(),
	})
}

// mismoOrigen: Fetch Metadata primero, y sin `Origin` se deja pasar, que es lo
// que permite a curl y a las suites llegar. Sin navegador no hay cookie ajena
// que aprovechar.
func (s *Server) mismoOrigen(r *http.Request) bool {
	if site := r.Header.Get("sec-fetch-site"); site != "" && site != "same-origin" && site != "none" {
		return false
	}
	origen := r.Header.Get("origin")
	if origen == "" {
		return true
	}
	host := s.publicHost
	if host == "" {
		host = r.Host
	}
	return strings.HasSuffix(origen, "://"+host)
}
