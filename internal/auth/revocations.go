package auth

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"os"
	"path/filepath"
	"unicode/utf8"
)

var errRevocations = errors.New("invalid session revocations")

// Un mapa JSON con claves repetidas es ambiguo. No elegir la última marca
// ni guardar un mapa parcialmente decodificado sobre la fuente original.
func readRevocations(raw []byte) (map[string]int64, error) {
	if !utf8.Valid(raw) {
		return nil, errRevocations
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	if token, err := dec.Token(); err != nil || token != json.Delim('{') {
		return nil, errRevocations
	}
	result := map[string]int64{}
	for dec.More() {
		token, err := dec.Token()
		sub, ok := token.(string)
		if err != nil || !ok || sub == "" {
			return nil, errRevocations
		}
		if _, seen := result[sub]; seen {
			return nil, errRevocations
		}
		var stamp int64
		if dec.Decode(&stamp) != nil || stamp <= 0 {
			return nil, errRevocations
		}
		result[sub] = stamp
	}
	if token, err := dec.Token(); err != nil || token != json.Delim('}') {
		return nil, errRevocations
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, errRevocations
	}
	return result, nil
}

// Un escritor por volumen. Comprobar el fichero aun con caché permite
// reconocer un reemplazo o reparación sin reiniciar el servicio.
func (v *Verifier) cargarRevocaciones() error {
	path := v.archivo()
	info, err := os.Lstat(path)
	if os.IsNotExist(err) && !v.existiaLista {
		if dir, e := os.Stat(v.storeDir); e != nil || !dir.IsDir() {
			return errRevocations
		}
		v.revocadas = nil
		v.archivoPrevio = nil
		v.cargadas = true
		return nil
	}
	if err != nil {
		v.cargadas = false
		return errRevocations
	}
	v.existiaLista = true
	if !regularRevocations(info) {
		v.cargadas = false
		return errRevocations
	}
	prev := v.archivoPrevio
	if v.cargadas && prev != nil && os.SameFile(prev, info) && prev.Size() == info.Size() && prev.ModTime() == info.ModTime() && prev.Mode() == info.Mode() {
		return nil
	}
	v.cargadas = false
	f, err := openRevocations(path)
	if err != nil {
		return err
	}
	defer f.Close()
	actual, err := f.Stat()
	if err != nil || !regularRevocations(actual) || !os.SameFile(actual, info) {
		return errRevocations
	}
	raw, err := io.ReadAll(f)
	if err != nil {
		return err
	}
	marks, err := readRevocations(raw)
	if err != nil {
		return err
	}
	v.revocadas, v.archivoPrevio, v.cargadas = marks, actual, true
	return nil
}

// Revocar nunca acorta una revocación, ni siquiera si se corrigió el reloj.
func (v *Verifier) Revocar(sub string) error {
	if sub == "" || !utf8.ValidString(sub) {
		return errRevocations
	}
	return v.actualizarRevocaciones(sub)
}

// PruneRevocations también funciona en reposo. Una primera instalación
// sin cierres conserva la ausencia del fichero.
func (v *Verifier) PruneRevocations() error {
	return v.actualizarRevocaciones("")
}

func (v *Verifier) actualizarRevocaciones(sub string) error {
	v.mu.Lock()
	defer v.mu.Unlock()
	// Para modificar el fichero leer siempre el original completo.
	v.cargadas = false
	if err := v.cargarRevocaciones(); err != nil {
		return err
	}
	now := v.now()
	limit := now.Add(-RevocationTTL).UnixMilli()
	mapa := make(map[string]int64, len(v.revocadas))
	maps.Copy(mapa, v.revocadas)
	maps.DeleteFunc(mapa, func(_ string, stamp int64) bool { return stamp <= limit })
	if sub != "" {
		mapa[sub] = max(mapa[sub], now.UnixMilli())
	} else if len(mapa) == len(v.revocadas) {
		return nil
	}
	return v.guardarRevocaciones(mapa)
}

func (v *Verifier) guardarRevocaciones(mapa map[string]int64) error {
	if err := os.MkdirAll(filepath.Dir(v.archivo()), 0o700); err != nil {
		return err
	}
	datos, err := json.Marshal(mapa)
	if err != nil {
		return err
	}
	// Atómica: un fichero a medias por un corte dejaría la lista ilegible.
	tmp, err := os.CreateTemp(filepath.Dir(v.archivo()), ".revocaciones-*.json")
	if err != nil {
		return err
	}
	nombre := tmp.Name()
	defer os.Remove(nombre)
	if err := tmp.Chmod(0o600); err != nil {
		tmp.Close()
		return err
	}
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
	if err := os.Rename(nombre, v.archivo()); err != nil {
		return err
	}
	v.cargadas = false
	v.existiaLista = true
	return syncRevocations(v.storeDir)
}
