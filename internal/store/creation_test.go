package store

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestCreationDeadlineCannotRecreateSweptRecords(t *testing.T) {
	for _, burn := range []bool{false, true} {
		s := nuevoAlmacen(t)
		now := time.Now()
		s.now = func() time.Time { return now }
		until := now.Add(15 * time.Minute).UnixMilli()
		message := func() Meta {
			return Meta{ID: "abc123def456", Owner: "alice", Ciphertext: "fixture", IV: "iv",
				CreatedAt: now.UnixMilli(), ExpiresAt: now.Add(time.Hour).UnixMilli(), MaxViews: 1}
		}
		m := message()
		if _, err := s.CreateOnce(m, until); err != nil {
			t.Fatal(err)
		}
		if burn {
			if _, err := s.Consume(m.ID); err != nil {
				t.Fatal(err)
			}
		}
		now = time.UnixMilli(until)
		if _, err := s.CreateOnce(message(), until); !errors.Is(err, ErrExpired) {
			t.Fatalf("permit valid at its deadline: %v", err)
		}
		checkRecord(t, s, m, true)
		now = now.Add(TombstoneTTL + time.Hour)
		s.CleanupExpired()
		checkRecord(t, s, m, false)
		if _, err := s.CreateOnce(message(), until); !errors.Is(err, ErrExpired) {
			t.Fatalf("late retry after cleanup: %v", err)
		}
		checkRecord(t, s, m, false)
	}
}

func TestCreateOnceRejectsObstructionsAndOtherOwners(t *testing.T) {
	s := nuevoAlmacen(t)
	now := time.Now()
	until := now.Add(15 * time.Minute).UnixMilli()
	m := Meta{ID: "abcdefghijkl", Owner: "alice", Ciphertext: "fixture", IV: "iv",
		CreatedAt: now.UnixMilli(), ExpiresAt: now.Add(time.Hour).UnixMilli(), MaxViews: 1}
	if _, err := s.CreateOnce(m, until); err != nil {
		t.Fatal(err)
	}
	other := m
	other.Owner = "bob"
	if _, err := s.CreateOnce(other, until); !errors.Is(err, ErrConflict) {
		t.Fatalf("different owner: %v", err)
	}
	other.ID = "dirCollision"
	if err := os.Mkdir(filepath.Join(s.dir, other.ID), 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreateOnce(other, until); !errors.Is(err, ErrStorage) {
		t.Fatalf("directory without metadata reused: %v", err)
	}
	other.ID = "testLinkedID"
	if err := os.Symlink(filepath.Join(s.dir, m.ID), filepath.Join(s.dir, other.ID)); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreateOnce(other, until); !errors.Is(err, ErrStorage) {
		t.Fatalf("symlink followed: %v", err)
	}
	got, err := s.Consume(m.ID)
	if err != nil || got.Owner != m.Owner || got.Ciphertext != m.Ciphertext || got.ViewCount != 1 {
		t.Fatal("original record changed")
	}
}
