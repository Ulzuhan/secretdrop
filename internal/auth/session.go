// Package auth gestiona la sesión y las revocaciones de SecretDrop.
package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/Ulzuhan/secretdrop/internal/sessioncheck"
)

const CookieName = "secretdrop_session"

// RevocationTTL: más allá una marca ya no puede impedir nada, porque la propia
// cookie habría caducado.
const RevocationTTL = 25 * time.Hour

type Account struct {
	Sub   string `json:"sub"`
	Email string `json:"email"`
	Name  string `json:"name,omitempty"`
}

type claims struct {
	Sub   string   `json:"sub"`
	Email string   `json:"email"`
	Name  string   `json:"name"`
	Exp   *float64 `json:"exp"`
	Iat   *float64 `json:"iat"`
}

type Verifier struct {
	secret        []byte
	ttl           time.Duration
	storeDir      string
	mu            sync.Mutex
	revocadas     map[string]int64
	cargadas      bool
	archivoPrevio os.FileInfo
	existiaLista  bool
	now           func() time.Time
}

func NewVerifier(secret string, ttl time.Duration, storeDir string) *Verifier {
	return &Verifier{secret: []byte(secret), ttl: ttl, storeDir: storeDir, now: time.Now}
}

func (v *Verifier) firmar(payload string) string {
	mac := hmac.New(sha256.New, v.secret)
	mac.Write([]byte(payload))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// PanelID vincula una página ya abierta a la cookie que la creó. La marca
// no permite iniciar sesión. La cookie HttpOnly sigue siendo obligatoria.
func (v *Verifier) PanelID(cookie string) string {
	if cookie == "" || len(v.secret) == 0 {
		return ""
	}
	return v.firmar("secretdrop.panel.v1\x00" + cookie)
}

// Account sólo devuelve una cuenta si se pudo validar la sesión completa.
func (v *Verifier) Account(token string) *Account {
	account, _ := v.CheckAccount(token)
	return account
}

// CheckAccount separa una sesión no válida (nil, nil) de un fallo temporal
// del registro (nil, error). En ninguno de los dos casos autoriza el acceso.
//
// La firma se comprueba sobre los BYTES RECIBIDOS, no sobre el JSON vuelto a
// serializar. Decodificar, reserializar y luego verificar aceptaría cualquier
// reordenación o espaciado que produjera el mismo objeto.
func (v *Verifier) CheckAccount(token string) (*Account, error) {
	if len(v.secret) == 0 || token == "" {
		return nil, nil
	}
	dot := strings.LastIndex(token, ".")
	if dot <= 0 {
		return nil, nil
	}
	payload, provided := token[:dot], token[dot+1:]

	// Tiempo constante: una comparación normal filtra la firma byte a byte por
	// lo que tarda en contestar.
	if !hmac.Equal([]byte(provided), []byte(v.firmar(payload))) {
		return nil, nil
	}

	crudo, err := base64.RawURLEncoding.DecodeString(payload)
	if err != nil {
		return nil, nil
	}
	var c claims
	if json.Unmarshal(crudo, &c) != nil {
		return nil, nil
	}
	ahora := v.now().UnixMilli()
	if c.Exp == nil || int64(*c.Exp) <= ahora {
		return nil, nil
	}
	if c.Sub == "" || c.Email == "" {
		return nil, nil
	}
	// Las cookies emitidas antes de que existiera `iat` se fechan por su
	// caducidad: se emitieron una vida de sesión antes. En el peor caso revoca
	// de más, que es el lado bueno por el que equivocarse.
	emitida := int64(*c.Exp) - v.ttl.Milliseconds()
	if c.Iat != nil {
		emitida = int64(*c.Iat)
	}
	if revoked, err := v.revocadaDespuesDe(c.Sub, emitida, sessioncheck.CookieMark(token)); err != nil || revoked {
		return nil, err
	}
	return &Account{Sub: c.Sub, Email: c.Email, Name: c.Name}, nil
}

func (v *Verifier) archivo() string { return filepath.Join(v.storeDir, "revocaciones.json") }

// Si falla la lectura sólo cerramos el acceso autenticado. Nunca se consulta
// el registro de sesiones para abrir un enlace público.
func (v *Verifier) revocadaDespuesDe(sub string, emitida int64, cookie string) (bool, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if err := v.cargarRevocaciones(); err != nil {
		return false, err
	}
	if stamp, ok := v.revocadas[cookie]; ok && stamp > v.now().Add(-RevocationTTL).UnixMilli() {
		return true, nil
	}
	cuando, hay := v.revocadas[sub]
	return hay && cuando > v.now().Add(-RevocationTTL).UnixMilli() && emitida <= cuando, nil
}

// Olvidar vuelve a leer la lista del disco. La usa el aviso de cierre tras
// escribirla, y las pruebas.
func (v *Verifier) Olvidar() {
	v.mu.Lock()
	v.cargadas = false
	v.mu.Unlock()
}
