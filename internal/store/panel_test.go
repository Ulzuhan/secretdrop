package store

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestPanelScopeDatesAndRetention(t *testing.T) {
	s := nuevoAlmacen(t)
	now := time.Now().Truncate(time.Millisecond)
	s.now = func() time.Time { return now }
	stamp := now.UnixMilli()
	live := sembrar(t, s, Meta{Owner: "alice", CreatedAt: stamp - 5, IV: "random-iv", MaxViews: 5, ViewCount: 2})
	other := sembrar(t, s, Meta{Owner: "bob"})
	old := sembrar(t, s, Meta{})
	exp := sembrar(t, s, Meta{Owner: "alice", CreatedAt: stamp - 50, ExpiresAt: stamp})
	first := sembrar(t, s, Meta{Owner: "alice", CreatedAt: stamp - 150})
	if _, err := s.Consume(first.ID); err != nil {
		t.Fatal(err)
	}
	list := s.Panel("alice")
	if len(list) != 3 || list[0].ID != live.ID || list[0].State != "opened" || list[1].State != "expired" || list[2].State != "spent" || list[2].ClosedAt != stamp {
		t.Fatal(list)
	}
	data, _ := json.Marshal(list)
	for _, x := range []string{"owner", "ciphertext", `"iv"`, "random-iv", live.Ciphertext, other.ID, old.ID} {
		if strings.Contains(string(data), x) {
			t.Fatal("unexpected field")
		}
	}
	if len(s.Panel("")) != 0 || len(s.Panel("bob")) != 1 || len(s.List("alice")) != 1 {
		t.Fatal("scope")
	}
	for _, pair := range [][2]string{{"", old.ID}, {"alice", old.ID}, {"bob", live.ID}, {"alice", other.ID}, {"alice", "../badpath"}} {
		if link, err := s.Revoke(pair[0], pair[1]); err != ErrNotFound || link != (Link{}) {
			t.Fatal("ownership")
		}
	}
	if _, err := s.Revoke("alice", exp.ID); err != ErrExpired {
		t.Fatal(err)
	}
	if _, err := s.Revoke("alice", first.ID); err != ErrBurned {
		t.Fatal(err)
	}
	marker, err := s.Revoke("alice", live.ID)
	if err != nil || marker.State != "revoked" || marker.ViewCount != 2 || marker.ClosedAt != stamp || len(s.List("alice")) != 0 {
		t.Fatal(marker, err)
	}
	stored, err := s.leerDisco(live.ID)
	if err != nil || stored.Ciphertext != "" || stored.IV != "" || !stored.Burned || !stored.Revoked || stored.BurnedAt != stamp || stored.ViewCount != 2 {
		t.Fatal("bad marker", err)
	}
	if s.CleanupExpired() != 1 {
		t.Fatal("expiry not reclaimed")
	}
	checkRecord(t, s, exp, false)
	now = now.Add(6 * 24 * time.Hour)
	restarted := New(s.dir, 1<<20, 100)
	restarted.now = s.now
	if err := restarted.Hydrate(); err != nil {
		t.Fatal(err)
	}
	if got, err := restarted.Revoke("alice", live.ID); err != nil || got != marker {
		t.Fatal("replay")
	}
	if got, err := restarted.Consume(live.ID); err != ErrBurned || got != (Meta{}) {
		t.Fatal("revived")
	}
	now = now.Add(24 * time.Hour)
	if len(restarted.Panel("alice")) != 0 || restarted.CleanupExpired() != 2 {
		t.Fatal("seven day limit")
	}
	checkRecord(t, restarted, live, false)
}

func TestConcurrentRevokeAndConsume(t *testing.T) {
	for _, limit := range []int{1, 3, 10} {
		s := nuevoAlmacen(t)
		for range 12 {
			item := sembrar(t, s, Meta{Owner: "alice", MaxViews: limit, IV: "iv"})
			start := make(chan struct{})
			var reads, revokes atomic.Int32
			var wg sync.WaitGroup
			for i := range 32 {
				wg.Go(func() {
					<-start
					if i%4 == 0 {
						v, err := s.Revoke("alice", item.ID)
						if err == nil && v.State == "revoked" {
							revokes.Add(1)
						} else if err != ErrBurned {
							t.Error("revoke", err)
						}
					} else {
						v, err := s.Consume(item.ID)
						if err == nil && v.Ciphertext == item.Ciphertext {
							reads.Add(1)
						} else if err != ErrBurned {
							t.Error("consume", err)
						}
					}
				})
			}
			close(start)
			wg.Wait()
			saved, err := s.leerDisco(item.ID)
			if err != nil || !saved.Burned || saved.Ciphertext != "" || saved.IV != "" || saved.ViewCount != int(reads.Load()) || saved.ViewCount > limit || saved.Revoked != (saved.ViewCount < limit) || saved.Revoked != (revokes.Load() == 8) {
				t.Fatal("inconsistent close", err)
			}
			if _, err := s.Consume(item.ID); err != ErrBurned {
				t.Fatal("late read", err)
			}
		}
	}
}

func TestRevokeWriteFailureDoesNotConfirm(t *testing.T) {
	s := nuevoAlmacen(t)
	m := sembrar(t, s, Meta{Owner: "alice"})
	original := s.dir
	s.dir = filepath.Join(t.TempDir(), "not-a-directory")
	if err := os.WriteFile(s.dir, []byte("test"), 0600); err != nil {
		t.Fatal(err)
	}
	if got, err := s.Revoke("alice", m.ID); !errors.Is(err, ErrStorage) || got != (Link{}) {
		t.Fatal("false success")
	}
	if s.Panel("alice")[0].State != "unopened" {
		t.Fatal("changed in memory")
	}
	s.dir = original
	if _, err := s.Revoke("alice", m.ID); err != nil {
		t.Fatal(err)
	}
}
