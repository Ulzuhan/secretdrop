package store

import (
	"errors"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestDuplicateTransport(t *testing.T) {
	s := nuevoAlmacen(t)
	m := sembrar(t, s, Meta{MaxViews: 3, Owner: "local"})
	const attempt = "first-attempt-opaque"
	var ok, duplicate atomic.Int32
	var wg sync.WaitGroup
	for range 24 {
		wg.Go(func() {
			got, err := s.ConsumeOnce(m.ID, attempt)
			switch {
			case err == nil && got.Ciphertext == m.Ciphertext && got.ViewCount == 1 && got.ReadProofs == [10]string{}:
				ok.Add(1)
			case err == ErrReplay && got == (Meta{}):
				duplicate.Add(1)
			default:
				t.Error("invalid transport response")
			}
		})
	}
	wg.Wait()
	if ok.Load() != 1 || duplicate.Load() != 23 {
		t.Fatal("duplicate delivery")
	}
	raw, err := os.ReadFile(s.path(m.ID))
	if err != nil || strings.Contains(string(raw), attempt) {
		t.Fatal("stored a raw attempt")
	}
	restarted := New(s.dir, 1<<20, 10)
	if err := restarted.Hydrate(); err != nil {
		t.Fatal(err)
	}
	if got, err := restarted.ConsumeOnce(m.ID, "second"); err != nil || got.ViewCount != 2 {
		t.Fatal("unable to spend an independent read")
	}
	if got, err := restarted.ConsumeOnce(m.ID, attempt); err != ErrReplay || got != (Meta{}) {
		t.Fatal("replay after restart or intervening read")
	}
	if got, err := restarted.ConsumeOnce(m.ID, "final"); err != nil || !got.Burned || got.ViewCount != 3 {
		t.Fatal("expected final read")
	}
	if got, err := restarted.ConsumeOnce(m.ID, "final"); err != ErrFinalReplay || !errors.Is(err, ErrReplay) || got != (Meta{}) {
		t.Fatal("replay of final delivery")
	}
	if _, err := restarted.ConsumeOnce(m.ID, "later"); err != ErrBurned {
		t.Fatal("spent link reopened")
	}
	closed, err := restarted.leerDisco(m.ID)
	if err != nil || closed.IV != "" || closed.Ciphertext != "" || closed.ReadProofs[0] == "" ||
		closed.ReadProofs != [10]string{closed.ReadProofs[0]} {
		t.Fatal("only the final proof may remain on closure")
	}
}

func TestRevokeClearsReadProofs(t *testing.T) {
	s := nuevoAlmacen(t)
	m := sembrar(t, s, Meta{MaxViews: 2, Owner: "local"})
	if _, err := s.ConsumeOnce(m.ID, "first"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Revoke(m.Owner, m.ID); err != nil {
		t.Fatal(err)
	}
	closed, err := s.leerDisco(m.ID)
	if err != nil || closed.ReadProofs != [10]string{} {
		t.Fatal("revoked records must not retain proofs")
	}
	if _, err := s.ConsumeOnce(m.ID, "first"); err != ErrBurned {
		t.Fatal("revocation must prevail over replay")
	}
}

func TestFinalReceiptExpiresAtRetentionBoundary(t *testing.T) {
	s := nuevoAlmacen(t)
	now := time.Now().Truncate(time.Millisecond)
	s.now = func() time.Time { return now }
	m := sembrar(t, s, Meta{Owner: "holder", MaxViews: 1})
	if _, err := s.ConsumeOnce(m.ID, "same"); err != nil {
		t.Fatal(err)
	}
	now = now.Add(TombstoneTTL - time.Millisecond)
	if _, err := s.ConsumeOnce(m.ID, "same"); err != ErrFinalReplay {
		t.Fatal("expected a final receipt")
	}
	now = now.Add(time.Millisecond)
	if got, err := s.ConsumeOnce(m.ID, "same"); err != ErrNotFound || got != (Meta{}) {
		t.Fatal("expired receipt was still available")
	}
	checkRecord(t, s, m, false)
}
