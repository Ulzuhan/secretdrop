package store

import (
	"context"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

const CleanupInterval = time.Minute

// CleanupStats nunca incluye rutas, ids, titulares ni contenido.
type CleanupStats struct {
	Removed int
	Failed  int
}

// Hydrate reconstruye el índice y purga antes de aceptar la primera petición.
func (s *Store) Hydrate() error {
	_, err := s.sweep(context.Background(), true)
	if os.IsNotExist(err) {
		return nil
	}
	return err
}

// CleanupExpired conserva el contrato de POST /api/cleanup.
func (s *Store) CleanupExpired() int {
	stats, _ := s.sweep(context.Background(), false)
	return stats.Removed
}

// RunCleanup se ejecuta en una sola goroutine. Un barrido lento no crea
// trabajadores adicionales y puede interrumpirse entre dos registros.
func (s *Store) RunCleanup(ctx context.Context, report func(CleanupStats)) {
	ticker := time.NewTicker(CleanupInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			stats, err := s.sweep(ctx, false)
			if ctx.Err() != nil {
				return
			}
			if err != nil {
				stats.Failed++
			}
			report(stats)
		}
	}
}

// El barrido automático, el manual y el de cuota comparten el mismo orden
// de bloqueos. El acceso a otros secretos sigue disponible durante las operaciones de disco.
func (s *Store) sweep(ctx context.Context, startup bool) (CleanupStats, error) {
	s.sweepMu.Lock()
	defer s.sweepMu.Unlock()
	var stats CleanupStats
	if err := ctx.Err(); err != nil {
		return stats, err
	}
	entries, err := os.ReadDir(s.dir)
	if err != nil {
		return stats, err
	}
	now := s.now().UnixMilli()
	for _, entry := range entries {
		if err := ctx.Err(); err != nil {
			return stats, err
		}
		id := entry.Name()
		if !entry.IsDir() || !ValidID(id) {
			continue
		}
		lock := s.lockFor(id)
		lock.Lock()
		if startup {
			s.removeStaleWrites(id, &stats)
		}
		meta, err := s.load(id)
		switch {
		case err != nil:
			if !os.IsNotExist(err) {
				stats.Failed++
			}
		case meta.due(now):
			if s.borrar(id) == nil {
				stats.Removed++
			} else {
				stats.Failed++
			}
		}
		lock.Unlock()
	}
	return stats, nil
}

// Un corte antes de rename puede dejar un segundo criptograma fuera del
// índice. Solo al arrancar, sin escritores, y solo temporales de escribir().
var temporaryMeta = regexp.MustCompile(`^\.meta-[0-9]{1,10}\.json$`)

func (s *Store) removeStaleWrites(id string, stats *CleanupStats) {
	dir := filepath.Join(s.dir, id)
	files, err := os.ReadDir(dir)
	if err != nil {
		stats.Failed++
		return
	}
	for _, f := range files {
		if f.Type().IsRegular() && temporaryMeta.MatchString(f.Name()) {
			if err := os.Remove(filepath.Join(dir, f.Name())); err != nil {
				stats.Failed++
			}
		}
	}
}
