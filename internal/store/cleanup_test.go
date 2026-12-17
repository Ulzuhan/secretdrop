package store

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

func checkRecord(t *testing.T, s *Store, m Meta, present bool) {
	t.Helper()
	_, err := os.Lstat(s.path(m.ID))
	s.mu.RLock()
	_, cached := s.index[m.ID]
	s.mu.RUnlock()
	if cached != present || (present && err != nil) || (!present && !os.IsNotExist(err)) {
		t.Fatalf("registro esperado=%t en caché=%t en disco=%t", present, cached, err == nil)
	}
}

func TestExactExpiry(t *testing.T) {
	s := nuevoAlmacen(t)
	now := time.Now().Truncate(time.Millisecond)
	s.now = func() time.Time { return now }
	cutoff := now.Add(time.Millisecond).UnixMilli()
	m := sembrar(t, s, Meta{Owner: "test", ExpiresAt: cutoff, MaxViews: 2})
	if _, err := s.Consume(m.ID); err != nil || len(s.List("test")) != 1 {
		t.Fatal("uso antes del límite")
	}
	now = now.Add(time.Millisecond)
	if len(s.List("test")) != 0 {
		t.Fatal("visible en el límite")
	}
	if got, err := s.Consume(m.ID); !errors.Is(err, ErrExpired) || got != (Meta{}) {
		t.Fatal("entrega en el límite")
	}
	checkRecord(t, s, m, false)
	if _, err := s.Consume(m.ID); !errors.Is(err, ErrNotFound) {
		t.Fatal("debe desaparecer tras la purga")
	}
}

func TestTombstoneUsesItsOwnClockAcrossRestarts(t *testing.T) {
	s := nuevoAlmacen(t)
	now := time.Now().Truncate(time.Millisecond)
	clock := func() time.Time { return now }
	s.now = clock
	m := sembrar(t, s, Meta{Owner: "test", IV: "iv", ExpiresAt: now.Add(time.Hour).UnixMilli()})
	if _, err := s.Consume(m.ID); err != nil {
		t.Fatal(err)
	}
	now = now.Add(TombstoneTTL - time.Millisecond)
	fresh := New(s.dir, 1<<20, 10)
	fresh.now = clock
	if err := fresh.Hydrate(); err != nil {
		t.Fatal(err)
	}
	if _, err := fresh.Consume(m.ID); !errors.Is(err, ErrBurned) || fresh.CleanupExpired() != 0 {
		t.Fatal("un acceso tras el TTL inicial no debe borrar la marca de uso")
	}
	marker, err := fresh.leerDisco(m.ID)
	if err != nil || marker.Ciphertext != "" || marker.IV != "" || marker.ViewCount != 1 || marker.Owner != m.Owner {
		t.Fatal("registro de uso incorrecto")
	}
	now = now.Add(time.Millisecond)
	if fresh.CleanupExpired() != 1 || fresh.CleanupExpired() != 0 {
		t.Fatal("purga al cumplir los siete días")
	}
	checkRecord(t, fresh, m, false)
}

func TestReclaimBeforeQuota(t *testing.T) {
	for _, reason := range []string{"bytes", "count", "old-marker"} {
		t.Run(reason, func(t *testing.T) {
			s := nuevoAlmacen(t)
			now := time.Now().Truncate(time.Millisecond)
			s.now = func() time.Time { return now }
			first := sembrar(t, s, Meta{Owner: "test", ExpiresAt: now.Add(time.Hour).UnixMilli()})
			if reason == "bytes" {
				s.maxBytes = 225
			} else {
				s.maxActive = 1
			}
			lifetime := time.Hour
			if reason == "old-marker" {
				if _, err := s.Consume(first.ID); err != nil {
					t.Fatal(err)
				}
				lifetime = TombstoneTTL
			}
			next := first
			next.ID, _ = NewID()
			next.ExpiresAt = now.Add(lifetime + time.Hour).UnixMilli()
			if s.Create(next) != ErrQuota {
				t.Fatal("no debe liberar registros antes de tiempo")
			}
			checkRecord(t, s, first, true)
			now = now.Add(lifetime)
			if err := s.Create(next); err != nil {
				t.Fatal("la cuota debe recuperarse al vencer", err)
			}
			checkRecord(t, s, first, false)
			checkRecord(t, s, next, true)
		})
	}
}

func TestPeriodicIdleCleanupAndStop(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := nuevoAlmacen(t)
		active := sembrar(t, s, Meta{Owner: "test"})
		expiring := sembrar(t, s, Meta{ExpiresAt: time.Now().Add(CleanupInterval).UnixMilli()})
		reports := make(chan CleanupStats, 4)
		ctx, cancel := context.WithCancel(t.Context())
		done := make(chan struct{})
		go func() {
			defer close(done)
			s.RunCleanup(ctx, func(stats CleanupStats) { reports <- stats })
		}()
		synctest.Wait()
		time.Sleep(CleanupInterval - time.Millisecond)
		checkRecord(t, s, expiring, true)
		time.Sleep(time.Millisecond)
		if stats := <-reports; stats.Removed != 1 || stats.Failed != 0 {
			t.Fatal("el primer barrido debe funcionar sin peticiones")
		}
		checkRecord(t, s, expiring, false)
		checkRecord(t, s, active, true)
		// Simular un fallo transitorio sin cambiar los permisos de la máquina.
		if err := os.Rename(s.dir, s.dir+"-offline"); err != nil {
			t.Fatal(err)
		}
		time.Sleep(CleanupInterval)
		stats := <-reports
		if err := os.Rename(s.dir+"-offline", s.dir); err != nil {
			t.Fatal(err)
		}
		if stats.Failed != 1 || stats.Removed != 0 {
			t.Fatal("falta aviso de error del directorio")
		}
		pending := sembrar(t, s, Meta{ExpiresAt: time.Now().UnixMilli()})
		time.Sleep(CleanupInterval)
		if stats := <-reports; stats.Removed != 1 || stats.Failed != 0 {
			t.Fatal("el proceso no se recuperó")
		}
		checkRecord(t, s, pending, false)
		cancel()
		<-done
		time.Sleep(2 * CleanupInterval)
		if len(reports) != 0 {
			t.Fatal("el barrido continuó tras cancelar el contexto")
		}
	})
}

func TestCleanupPreservesRevocationsAndForeignFiles(t *testing.T) {
	s := nuevoAlmacen(t)
	other := nuevoAlmacen(t)
	now := time.Now().Truncate(time.Millisecond)
	expired := sembrar(t, s, Meta{ExpiresAt: now.UnixMilli()})
	external := sembrar(t, other, Meta{ExpiresAt: now.UnixMilli()})
	if err := os.Symlink(filepath.Dir(other.path(external.ID)), filepath.Join(s.dir, external.ID)); err != nil {
		t.Fatal(err)
	}
	active := sembrar(t, s, Meta{Owner: "test"})
	write := func(path string, data string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(data), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	temp := filepath.Join(s.dir, active.ID, ".meta-12345.json")
	write(temp, "unfinished")
	files := map[string]string{
		filepath.Join(s.dir, "revocaciones.json"):           `{"test":1800000000000}`,
		filepath.Join(s.dir, active.ID, ".meta-other.json"): "other",
		filepath.Join(s.dir, expired.ID, "unrelated"):       "other",
		filepath.Join(s.dir, "not-an-id", "meta.json"):      "{}",
		s.path("Unknown12345"):                              `{"bad":true}`,
		s.path("Unknown12346"):                              `{"id":"Unknown12345","expiresAt":1,"maxViews":1}`,
		s.path("Unknown12347"):                              "{",
	}
	for path, data := range files {
		write(path, data)
	}
	if err := os.Mkdir(filepath.Join(s.dir, "Unknown12348"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(other.path(external.ID), s.path("Unknown12348")); err != nil {
		t.Fatal(err)
	}
	fresh := New(s.dir, 1<<20, 1000)
	fresh.now = func() time.Time { return now }
	if err := fresh.Hydrate(); err != nil {
		t.Fatal(err)
	}
	checkRecord(t, fresh, expired, false)
	checkRecord(t, fresh, active, true)
	checkRecord(t, other, external, true)
	if _, err := os.Stat(temp); !os.IsNotExist(err) {
		t.Fatal("quedó un temporal del proceso anterior")
	}
	if stats, err := fresh.sweep(t.Context(), false); err != nil || stats.Removed != 0 || stats.Failed != 4 {
		t.Fatal("registros no reconocibles", stats, err)
	}
	for path, data := range files {
		if raw, err := os.ReadFile(path); err != nil || string(raw) != data {
			t.Fatal("se modificó un fichero ajeno")
		}
	}
}

func TestCleanupDuringConsumptionAndCreation(t *testing.T) {
	s := nuevoAlmacen(t)
	active := sembrar(t, s, Meta{MaxViews: 3})
	expired := sembrar(t, s, Meta{ExpiresAt: time.Now().Add(-time.Millisecond).UnixMilli()})
	var group sync.WaitGroup
	var views, removed atomic.Int32
	for i := 0; i < 30; i++ {
		group.Go(func() {
			if _, err := s.Consume(active.ID); err == nil {
				views.Add(1)
			} else if !errors.Is(err, ErrBurned) {
				t.Error("lectura inesperada")
			}
		})
		group.Go(func() {
			removed.Add(int32(s.CleanupExpired()))
		})
		group.Go(func() {
			m := active
			m.ID, _ = NewID()
			m.Owner = "test"
			if s.Create(m) != nil {
				t.Error("falló la creación")
			}
		})
	}
	group.Wait()
	if views.Load() != 3 || removed.Load() != 1 || len(s.List("test")) != 30 {
		t.Fatal("cuentas incorrectas durante el barrido")
	}
	checkRecord(t, s, expired, false)
	checkRecord(t, s, active, true)
}
