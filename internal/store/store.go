// Package store guarda los secretos en el MISMO formato que la implementación
// Node: un directorio por id con su `meta.json`. Nada de base de datos, nada de
// renombrar campos. Lo que este paquete no puede permitirse es entregar un
// criptograma más veces de las que se pidió, ni entregarlo sin haber dejado
// constancia de la vista.
package store

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"hash/maphash"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"sync"
	"time"
)

// Meta conserva el formato de los registros anteriores. Una revocación
// también es una lápida burned, incluso para lectores que ignoran revoked.
type Meta struct {
	ID         string `json:"id"`
	Ciphertext string `json:"ciphertext"`
	IV         string `json:"iv"`
	ExpiresAt  int64  `json:"expiresAt"`
	MaxViews   int    `json:"maxViews"`
	ViewCount  int    `json:"viewCount"`
	CreatedAt  int64  `json:"createdAt"`
	Burned     bool   `json:"burned"`
	BurnedAt   int64  `json:"burnedAt,omitempty"`
	Owner      string `json:"owner,omitempty"`
	Revoked    bool   `json:"revoked,omitempty"`
	// Huellas por registro de intentos aleatorios, nunca de la clave o del
	// mensaje. Como máximo una por lectura. Los registros antiguos las omiten.
	ReadProofs [10]string `json:"readProofs,omitzero"`
}

// TombstoneTTL: una lápida se conserva siete días para poder responder «ya se
// usó» en vez de «no existe».
const TombstoneTTL = 7 * 24 * time.Hour

var idValido = regexp.MustCompile(`^[A-Za-z0-9_-]{12}$`)

// ValidID replica `idValido` de Node. No es cosmética: el id llega de la URL y
// se concatena con la ruta del almacén.
func ValidID(id string) bool { return idValido.MatchString(id) }

// Razones de un consumo fallido, con los mismos nombres que en Node para que la
// tabla de estados HTTP se lea igual en los dos sitios.
var (
	ErrNotFound    = errors.New("not_found")
	ErrExpired     = errors.New("expired")
	ErrBurned      = errors.New("burned")
	ErrReplay      = errors.New("read_already_counted")
	ErrFinalReplay = fmt.Errorf("%w: final", ErrReplay)
	ErrStorage     = errors.New("storage_error")
	ErrQuota       = errors.New("quota")
	ErrConflict    = errors.New("creation_conflict")
)

type Store struct {
	dir       string
	maxBytes  int64
	maxActive int
	mu        sync.RWMutex
	index     map[string]Meta
	locks     [256]sync.Mutex // acotados incluso al consultar enlaces desconocidos
	seed      maphash.Seed
	sweepMu   sync.Mutex
	createMu  sync.Mutex
	now       func() time.Time
}

func New(dir string, maxBytes int64, maxActive int) *Store {
	return &Store{dir: dir, maxBytes: maxBytes, maxActive: maxActive,
		index: map[string]Meta{}, seed: maphash.MakeSeed(), now: time.Now}
}

func (s *Store) lockFor(id string) *sync.Mutex {
	return &s.locks[maphash.String(s.seed, id)%uint64(len(s.locks))]
}

func (s *Store) path(id string) string { return filepath.Join(s.dir, id, "meta.json") }

// Un único criterio para leer, listar y purgar. Cuando se agotan los usos
// manda la fecha de consumo, incluso si antes vence el plazo original.
func (m Meta) due(now int64) bool {
	if m.Burned {
		return m.BurnedAt == 0 || m.BurnedAt <= now-TombstoneTTL.Milliseconds()
	}
	return m.ExpiresAt <= now
}

func (s *Store) regularDir(id string) bool {
	info, err := os.Lstat(filepath.Join(s.dir, id))
	return err == nil && info.IsDir()
}

func (s *Store) leerDisco(id string) (Meta, error) {
	var meta Meta
	if !s.regularDir(id) {
		return meta, os.ErrNotExist
	}
	info, err := os.Lstat(s.path(id))
	if err != nil {
		return meta, err
	}
	if !info.Mode().IsRegular() {
		return meta, ErrStorage
	}
	raw, err := os.ReadFile(s.path(id))
	if err != nil {
		return meta, err
	}
	if err := json.Unmarshal(raw, &meta); err != nil {
		return meta, err
	}
	if meta.ID != id || meta.ExpiresAt <= 0 || meta.MaxViews <= 0 ||
		(meta.Revoked && (!meta.Burned || meta.BurnedAt <= 0 || meta.IV != "" || meta.Ciphertext != "")) {
		return Meta{}, ErrStorage
	}
	return meta, nil
}

// El solicitante tiene el bloqueo del id. Con un solo proceso por almacén
// basta leer cada registro una vez, incluso con barridos periódicos.
func (s *Store) load(id string) (Meta, error) {
	s.mu.RLock()
	meta, ok := s.index[id]
	s.mu.RUnlock()
	if ok {
		return meta, nil
	}
	meta, err := s.leerDisco(id)
	if err != nil {
		return Meta{}, err
	}
	s.mu.Lock()
	s.index[id] = meta
	s.mu.Unlock()
	return meta, nil
}

// escribir deja el fichero en su sitio de una pieza: temporal en el MISMO
// directorio, sincronizado, y `rename` encima. Un lector nunca ve medio JSON.
func (s *Store) escribir(meta Meta) error {
	dir := filepath.Join(s.dir, meta.ID)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	if !s.regularDir(meta.ID) {
		return ErrStorage
	}
	datos, err := json.Marshal(meta)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".meta-*.json")
	if err != nil {
		return err
	}
	nombre := tmp.Name()
	defer os.Remove(nombre)
	if _, err := tmp.Write(datos); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(nombre, s.path(meta.ID)); err != nil {
		return err
	}
	s.mu.Lock()
	s.index[meta.ID] = meta
	s.mu.Unlock()
	return nil
}

func (s *Store) borrar(id string) error {
	s.mu.Lock()
	delete(s.index, id)
	s.mu.Unlock()
	if !s.regularDir(id) {
		return ErrStorage
	}
	if err := os.Remove(s.path(id)); err != nil && !os.IsNotExist(err) {
		return err
	}
	_ = os.Remove(filepath.Join(s.dir, id))
	return nil
}

// Consume reclama exactamente una vista. La cuenta se persiste ANTES de
// devolver el criptograma: si se cae entre una cosa y otra se consume sin
// entregar, que es el lado por el que hay que equivocarse.
func (s *Store) Consume(id string) (Meta, error) {
	return s.ConsumeOnce(id, "")
}

// ConsumeOnce registra el intento y la lectura en la misma escritura. Un
// reenvío de transporte no puede obtener el cuerpo ni consumir otra vista,
// tampoco en paralelo o después de reiniciar. GET antiguo no tiene intento.
func (s *Store) ConsumeOnce(id, attempt string) (Meta, error) {
	if !ValidID(id) {
		return Meta{}, ErrNotFound
	}
	lock := s.lockFor(id)
	lock.Lock()
	defer lock.Unlock()

	meta, err := s.load(id)
	if errors.Is(err, os.ErrNotExist) {
		return Meta{}, ErrNotFound
	}
	if err != nil {
		return Meta{}, ErrStorage
	}
	ahora := s.now().UnixMilli()
	if meta.due(ahora) {
		_ = s.borrar(id) // si falla, el barrido volverá a intentarlo
		if meta.Burned {
			// La marca y la huella final también caducan al cerrar su plazo.
			return Meta{}, ErrNotFound
		}
		return Meta{}, ErrExpired
	}
	var proof string
	if attempt != "" {
		digest := sha256.Sum256([]byte(id + ":" + attempt))
		proof = base64.RawURLEncoding.EncodeToString(digest[:16])
		if slices.Contains(meta.ReadProofs[:], proof) {
			if meta.Burned {
				return Meta{}, ErrFinalReplay
			}
			return Meta{}, ErrReplay
		}
	}
	if meta.Burned || meta.ViewCount >= meta.MaxViews {
		return Meta{}, ErrBurned
	}
	if proof != "" {
		if meta.ViewCount < 0 || meta.ViewCount >= len(meta.ReadProofs) {
			return Meta{}, ErrStorage
		}
		meta.ReadProofs[meta.ViewCount] = proof
	}
	meta.ViewCount++
	meta.Burned = meta.ViewCount >= meta.MaxViews
	entregado := meta
	entregado.ReadProofs = [10]string{}

	guardar := meta
	if meta.Burned {
		// La lápida va sin criptograma: lo que queda es la constancia de que
		// se usó, no el secreto.
		// Únicamente hace falta reconocer la repetición de la entrega final.
		guardar.ReadProofs = [10]string{proof}
		guardar.Ciphertext = ""
		guardar.IV = ""
		guardar.BurnedAt = ahora
	}
	if err := s.escribir(guardar); err != nil {
		return Meta{}, ErrStorage
	}
	return entregado, nil
}

// La cuota incluye todas las lápidas retenidas. Si falta espacio, dar una
// oportunidad a los registros ya vencidos antes de responder 507. Nunca
// esperar al barrido con un bloqueo de registro tomado.
func (s *Store) Create(meta Meta) error {
	s.createMu.Lock()
	defer s.createMu.Unlock()
	return s.createLocked(meta, 0)
}

// CreateOnce usa el propio registro como recibo. Bajo createMu, dos envíos
// concurrentes no pueden crear dos secretos. El permiso firmado vence antes
// de la caducidad mínima del mensaje y de la purga de cualquier lápida.
func (s *Store) CreateOnce(meta Meta, until int64) (Meta, error) {
	s.createMu.Lock()
	defer s.createMu.Unlock()
	if !ValidID(meta.ID) || meta.Owner == "" {
		return Meta{}, ErrStorage
	}
	if until <= s.now().UnixMilli() || until >= meta.ExpiresAt {
		return Meta{}, ErrExpired
	}

	// Comprobar el recibo ANTES de la cuota. Un reintento no escribe,
	// no prolonga el plazo y no reinicia lecturas, ni con el disco lleno.
	lock := s.lockFor(meta.ID)
	lock.Lock()
	info, err := os.Lstat(filepath.Join(s.dir, meta.ID))
	if !os.IsNotExist(err) {
		defer lock.Unlock()
		if err != nil || !info.IsDir() {
			return Meta{}, ErrStorage
		}
		old, err := s.load(meta.ID)
		if err != nil {
			return Meta{}, ErrStorage
		}
		if old.Owner != meta.Owner {
			return Meta{}, ErrConflict
		}
		if old.Burned || old.ViewCount >= old.MaxViews {
			return Meta{}, ErrBurned
		}
		if now := s.now().UnixMilli(); old.ExpiresAt <= now || until <= now {
			return Meta{}, ErrExpired
		}
		if old.Ciphertext != meta.Ciphertext || old.IV != meta.IV || old.MaxViews != meta.MaxViews ||
			old.ExpiresAt-old.CreatedAt != meta.ExpiresAt-meta.CreatedAt {
			return Meta{}, ErrConflict
		}
		return old, nil
	}
	// La limpieza por cuota puede necesitar este mismo bloqueo.
	lock.Unlock()
	if err := s.createLocked(meta, until); err != nil {
		return Meta{}, err
	}
	return meta, nil
}

func (s *Store) createLocked(meta Meta, until int64) error {
	if !ValidID(meta.ID) {
		return ErrStorage
	}
	nuevo, err := json.Marshal(meta)
	if err != nil {
		return ErrStorage
	}
	size := int64(len(nuevo))
	if err := s.checkQuota(size); err == ErrQuota {
		s.CleanupExpired()
		if err := s.checkQuota(size); err != nil {
			return err
		}
	} else if err != nil {
		return err
	}
	lock := s.lockFor(meta.ID)
	lock.Lock()
	defer lock.Unlock()
	if until != 0 && s.now().UnixMilli() >= until {
		return ErrExpired
	}
	if _, err := os.Lstat(filepath.Join(s.dir, meta.ID)); !os.IsNotExist(err) {
		return ErrStorage // nunca reemplazar otro id, ni seguir un enlace
	}
	if err := s.escribir(meta); err != nil {
		return ErrStorage
	}
	return nil
}

func (s *Store) checkQuota(size int64) error {
	entradas, err := os.ReadDir(s.dir)
	if err != nil && !os.IsNotExist(err) {
		return ErrStorage
	}
	var bytes int64
	var count int
	for _, e := range entradas {
		if !e.IsDir() || !ValidID(e.Name()) {
			continue
		}
		info, err := os.Lstat(s.path(e.Name()))
		if os.IsNotExist(err) {
			continue
		}
		if err != nil || !info.Mode().IsRegular() {
			return ErrStorage
		}
		bytes += info.Size()
		count++
	}
	if count >= s.maxActive || bytes+size > s.maxBytes {
		return ErrQuota
	}
	return nil
}

// List devuelve los vivos de ese titular, del más nuevo al más viejo y sin
// criptograma. Lo de otras cuentas y lo que no tiene dueño no sale.
func (s *Store) List(owner string) []Meta {
	ahora := s.now().UnixMilli()
	s.mu.RLock()
	defer s.mu.RUnlock()
	var vivos []Meta
	for _, meta := range s.index {
		if !meta.Burned && meta.ViewCount < meta.MaxViews && !meta.due(ahora) && meta.Owner != "" && meta.Owner == owner {
			meta.Ciphertext = ""
			meta.IV = ""
			vivos = append(vivos, meta)
		}
	}
	sort.Slice(vivos, func(i, j int) bool { return vivos[i].CreatedAt > vivos[j].CreatedAt })
	return vivos
}

// NewID: nueve bytes aleatorios en base64url, que dan los doce caracteres que
// espera `ValidID` y que ya llevan los enlaces emitidos.
func NewID() (string, error) {
	crudo := make([]byte, 9)
	if _, err := rand.Read(crudo); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(crudo), nil
}
