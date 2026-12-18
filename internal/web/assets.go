// Package web lleva dentro del binario lo que construye vite. Un solo fichero
// que desplegar, sin volumen de estáticos ni servidor delante repartiendo.
package web

import (
	"embed"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
	"time"
)

//go:embed all:dist
var incrustado embed.FS

// Recursos son los nombres con hash que vite ha generado en esta construcción.
// Van en el HTML, y por eso se leen del manifiesto en vez de escribirse a mano:
// un nombre desfasado da una página en blanco sin decir por qué.
type Recursos map[string]Pagina

type Pagina struct {
	JS           string
	CSS, Preload []string
}

type entrada struct {
	File    string   `json:"file"`
	Imports []string `json:"imports"`
	CSS     []string `json:"css"`
	IsEntry bool     `json:"isEntry"`
}

// Cargar lee el manifiesto. Devuelve recursos vacíos si no hay construcción:
// el binario sigue sirviendo la API, que es lo que permite probarlo sin haber
// pasado por vite.
func Cargar() (Recursos, error) {
	crudo, err := incrustado.ReadFile("dist/.vite/manifest.json")
	if err != nil {
		return Recursos{}, nil
	}
	var manifiesto map[string]entrada
	if err := json.Unmarshal(crudo, &manifiesto); err != nil {
		return Recursos{}, err
	}
	return resolver(manifiesto)
}

// Sólo se incluyen dependencias estáticas de la entrada elegida por Go. Los
// estilos de las dependencias preceden a los propios y cada módulo se pide
// una vez, en paralelo, sin esperar a que se ejecute el primero.
func resolver(manifiesto map[string]entrada) (Recursos, error) {
	resultado := Recursos{}
	for page, key := range map[string]string{
		"landing": "src/main.tsx", "tool": "src/tool.tsx", "viewer": "src/viewer.tsx",
	} {
		if !manifiesto[key].IsEntry {
			return nil, fmt.Errorf("falta entrada %s", key)
		}
		p := Pagina{JS: "/" + manifiesto[key].File}
		seen := map[string]bool{}
		styles := map[string]bool{}
		var walk func(string) error
		walk = func(name string) error {
			if seen[name] {
				return nil
			}
			seen[name] = true
			e, ok := manifiesto[name]
			if !ok || e.File == "" {
				return fmt.Errorf("falta módulo %s", name)
			}
			for _, dep := range e.Imports {
				if err := walk(dep); err != nil {
					return err
				}
			}
			if name != key {
				p.Preload = append(p.Preload, "/"+e.File)
			}
			for _, file := range e.CSS {
				if !styles[file] {
					styles[file] = true
					p.CSS = append(p.CSS, "/"+file)
				}
			}
			return nil
		}
		if err := walk(key); err != nil {
			return nil, err
		}
		resultado[page] = p
	}
	resultado["notfound"] = resultado["landing"]
	return resultado, nil
}

// Publicos son los ficheros que vite copia de `public/` a la raíz de dist: el
// logo del pie y la imagen de OpenGraph. Se enumeran en vez de escribirlos a
// mano para que añadir uno a `public/` no exija tocar Go.
//
// Van aparte de los recursos con hash porque su nombre NO cambia con el
// contenido: no se pueden cachear para siempre. Un /og.jpg inmutable en el
// navegador de alguien es una tarjeta de enlace desfasada para siempre.
func Publicos() ([]string, http.Handler, error) {
	entradas, err := fs.ReadDir(incrustado, "dist")
	if err != nil {
		return nil, nil, err
	}
	sub, err := fs.Sub(incrustado, "dist")
	if err != nil {
		return nil, nil, err
	}
	nombres := []string{}
	for _, e := range entradas {
		// `assets` lleva lo construido con hash y `.vite` el manifiesto, que no
		// es del sitio. `.gitkeep` sólo existe para que el paquete compile.
		if e.IsDir() || e.Name() == ".gitkeep" {
			continue
		}
		nombres = append(nombres, "/"+e.Name())
	}
	ficheros := http.FileServer(http.FS(sub))
	return nombres, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=3600")
		ficheros.ServeHTTP(w, r)
	}), nil
}

func aceptaGzip(headers []string) bool {
	for _, header := range headers {
		for _, spec := range strings.Split(header, ",") {
			coding, params, hasParams := strings.Cut(strings.ToLower(spec), ";")
			if strings.TrimSpace(coding) != "gzip" {
				continue
			}
			if !hasParams {
				return true
			}
			value, ok := strings.CutPrefix(strings.TrimSpace(params), "q=")
			q, err := strconv.ParseFloat(value, 64)
			return ok && err == nil && q > 0 && q <= 1
		}
	}
	return false
}

// Handler sirve lo construido. Los nombres llevan hash del contenido, así que
// se pueden cachear para siempre: si cambia el contenido, cambia el nombre.
func Handler() (http.Handler, error) {
	sub, err := fs.Sub(incrustado, "dist")
	if err != nil {
		return nil, err
	}
	ficheros := http.FileServer(http.FS(sub))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// El manifiesto es de la construcción, no del sitio: no se sirve.
		if strings.HasPrefix(r.URL.Path, "/.vite/") {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		// Se negocian únicamente variantes públicas calculadas al compilar.
		// No se comprimen HTML personalizado ni respuestas de la API.
		name, asset := strings.CutPrefix(r.URL.Path, "/assets/")
		if asset && path.Base(name) == name && (path.Ext(name) == ".js" || path.Ext(name) == ".css" || path.Ext(name) == ".svg") {
			w.Header().Set("Vary", "Accept-Encoding")
			if r.Header.Get("Range") == "" && aceptaGzip(r.Header.Values("Accept-Encoding")) {
				if file, err := incrustado.Open("dist/.gzip/" + name); err == nil {
					defer file.Close()
					w.Header().Set("Content-Encoding", "gzip")
					w.Header().Set("Content-Type", mime.TypeByExtension(path.Ext(name)))
					http.ServeContent(w, r, name, time.Time{}, file.(io.ReadSeeker))
					return
				}
			}
		}
		ficheros.ServeHTTP(w, r)
	}), nil
}
