package httpapi

import (
	"net/http"
	"strconv"
	"strings"
)

// El navegador reutiliza sólo las traducciones de la página actual. Ningún
// campo de la tarjeta depende de la cuenta, la ruta o los datos del secreto.
type copyPage struct {
	Title, Description string
}

type language struct {
	Locale, Alt, Noscript, Home string
	Pages                       map[string]copyPage
}

var languages = map[string]language{
	"en": {
		Locale: "en_US", Alt: "SecretDrop padlock. Share secrets with an expiry time and a read limit.",
		Noscript: "Enable JavaScript to encrypt and open secrets in your browser.", Home: "Back to SecretDrop",
		Pages: map[string]copyPage{
			"landing":  {"Share encrypted secrets", "Share a password, credentials, code or a message with a link. Set an expiry time and a read limit. Your browser encrypts the content before sending it."},
			"viewer":   {"Open a secret", "A private link from SecretDrop. Opening this page doesn’t use a read. Choose when to reveal the message in your browser."},
			"tool":     {"My secrets", "Create encrypted links, check remaining reads and expiry times, or revoke access."},
			"notfound": {"Page not found", "Check the address or return to SecretDrop."},
			"failure":  {"Page unavailable", "We couldn’t load this page. Please try again in a moment."},
		},
	},
	"es": {
		Locale: "es_ES", Alt: "Candado de SecretDrop. Comparte secretos con caducidad y límite de lecturas.",
		Noscript: "Activa JavaScript para cifrar y abrir secretos en el navegador.", Home: "Volver a SecretDrop",
		Pages: map[string]copyPage{
			"landing":  {"Comparte secretos cifrados", "Comparte contraseñas, credenciales, código o mensajes con un enlace. Decide cuándo caduca y cuántas lecturas permite. El navegador cifra el contenido antes de enviarlo."},
			"viewer":   {"Abrir un secreto", "Enlace privado de SecretDrop. Abrir esta página no consume lecturas. Tú decides cuándo revelar el mensaje en el navegador."},
			"tool":     {"Mis secretos", "Crea enlaces cifrados, consulta las lecturas disponibles y la fecha de caducidad o revoca el acceso."},
			"notfound": {"Página no encontrada", "Comprueba la dirección o vuelve a SecretDrop."},
			"failure":  {"Página no disponible", "No se ha podido cargar la página. Inténtalo de nuevo en unos instantes."},
		},
	},
	"fr": {
		Locale: "fr_FR", Alt: "Cadenas de SecretDrop. Partagez des secrets avec une durée de validité et un nombre de lectures limité.",
		Noscript: "Activez JavaScript pour chiffrer et ouvrir les secrets dans votre navigateur.", Home: "Retour à SecretDrop",
		Pages: map[string]copyPage{
			"landing":  {"Partagez des secrets chiffrés", "Partagez un mot de passe, des identifiants, du code ou un message par lien. Limitez la durée et les lectures. Le navigateur chiffre le contenu avant l’envoi."},
			"viewer":   {"Ouvrir un secret", "Lien privé de SecretDrop. Ouvrir cette page ne compte pas comme une lecture. Vous décidez quand afficher le message dans votre navigateur."},
			"tool":     {"Mes secrets", "Créez des liens chiffrés, consultez les lectures restantes et les dates d’expiration ou révoquez l’accès."},
			"notfound": {"Page introuvable", "Vérifiez l’adresse ou revenez à SecretDrop."},
			"failure":  {"Page indisponible", "La page n’a pas pu être chargée. Réessayez dans quelques instants."},
		},
	},
	"de": {
		Locale: "de_DE", Alt: "Vorhängeschloss von SecretDrop. Teile Geheimnisse mit Ablaufdatum und begrenzten Aufrufen.",
		Noscript: "Aktiviere JavaScript, um Geheimnisse im Browser zu verschlüsseln und zu öffnen.", Home: "Zurück zu SecretDrop",
		Pages: map[string]copyPage{
			"landing":  {"Geheimnisse verschlüsselt teilen", "Teile Passwörter, Zugangsdaten, Code oder Nachrichten per Link. Lege Ablaufzeit und Aufrufe fest. Dein Browser verschlüsselt den Inhalt vor dem Versand."},
			"viewer":   {"Geheimnis öffnen", "Privater Link von SecretDrop. Das Öffnen dieser Seite zählt noch nicht als Aufruf. Du entscheidest, wann du die Nachricht im Browser anzeigst."},
			"tool":     {"Meine Geheimnisse", "Erstelle verschlüsselte Links, prüfe verbleibende Aufrufe und Ablaufzeiten oder widerrufe den Zugriff."},
			"notfound": {"Seite nicht gefunden", "Prüfe die Adresse oder kehre zu SecretDrop zurück."},
			"failure":  {"Seite nicht verfügbar", "Die Seite konnte nicht geladen werden. Versuche es in Kürze erneut."},
		},
	},
}

func (s *Server) language(r *http.Request) string {
	if query := r.URL.Query()["lang"]; len(query) == 1 {
		if _, ok := languages[query[0]]; ok {
			return query[0]
		}
	}
	if s.publicHost == "secret.kaicorplabs.com" {
		if c := r.CookiesNamed("kc_ui_lang"); len(c) == 1 {
			if _, ok := languages[c[0].Value]; ok {
				return c[0].Value
			}
		}
	}
	best, weight := "en", 0.0
	for _, param := range strings.Split(r.Header.Get("Accept-Language"), ",") {
		tag, quality, hasQuality := strings.Cut(strings.ToLower(strings.TrimSpace(param)), ";")
		code, _, _ := strings.Cut(strings.TrimSpace(tag), "-")
		if _, ok := languages[code]; !ok {
			continue
		}
		q := 1.0
		if hasQuality {
			value, ok := strings.CutPrefix(strings.TrimSpace(quality), "q=")
			n, err := strconv.ParseFloat(value, 64)
			if !ok || err != nil {
				continue
			}
			q = n
		}
		if q > weight && q <= 1 {
			best, weight = code, q
		}
	}
	return best
}

type preview struct {
	Title, Description, Locale, Alt, Image, URL string
}

func (s *Server) previews(page string) map[string]preview {
	result := make(map[string]preview, len(languages))
	for code, text := range languages {
		file, path := "/og.jpg", "/"
		if code != "en" {
			file, path = "/og-"+code+".jpg", "/?lang="+code
		}
		copy := text.Pages[page]
		card := preview{Title: copy.Title + " · SecretDrop", Description: copy.Description,
			Locale: text.Locale, Alt: text.Alt, Image: s.canonica(file)}
		if page == "landing" {
			card.URL = s.canonica(path)
		}
		result[code] = card
	}
	return result
}

func (s *Server) languageHeaders(w http.ResponseWriter, r *http.Request, private bool) string {
	lang := s.language(r)
	w.Header().Set("Content-Language", lang)
	w.Header().Set("Vary", "Accept-Language, Cookie")
	if private {
		w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	}
	return lang
}
