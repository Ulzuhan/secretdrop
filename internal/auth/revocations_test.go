package auth

import (
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

func TestRevocationFileFailureIsNotAnEmptyList(t *testing.T) {
	for _, tc := range []struct{ name, body string }{
		{"truncated", "{"}, {"null", "null"}, {"array", "[]"}, {"zero", `{"other":0}`},
		{"negative", `{"other":-1}`}, {"no-sub", `{"":1}`}, {"invalid-time", `{"other":null}`},
		{"duplicate", `{"other":1,"oth\u0065r":2}`}, {"trailing", `{}{}`},
		{"symlink", "{}"}, {"hardlink", "{}"}, {"dangling", "{}"}, {"directory", "{}"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			v := NewVerifier(secreto, 12*time.Hour, root)
			token := acunar(t, viva(), secreto)
			if v.Account(token) == nil {
				t.Fatal("first run without a revocation file")
			}
			path := v.archivo()
			other := filepath.Join(root, "other.json")
			if err := os.WriteFile(other, []byte(tc.body), 0600); err != nil {
				t.Fatal(err)
			}
			var err error
			switch tc.name {
			case "symlink":
				err = os.Symlink(other, path)
			case "dangling":
				err = os.Symlink(other+".gone", path)
			case "hardlink":
				err = os.Link(other, path)
			case "directory":
				err = os.Mkdir(path, 0700)
			default:
				err = os.WriteFile(path, []byte(tc.body), 0600)
			}
			if err != nil {
				t.Fatal(err)
			}
			before, err := os.Lstat(path)
			if err != nil {
				t.Fatal(err)
			}
			v.Olvidar()
			if v.Account(token) != nil || v.Account(token) != nil {
				t.Error("account accepted without verified revocations")
			}
			if err := v.Revocar("another"); err == nil {
				t.Error("invalid list overwritten")
			}
			after, err := os.Lstat(path)
			if err != nil || !os.SameFile(before, after) {
				t.Fatal("must preserve the original file for recovery")
			}
			if err := os.Remove(path); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, []byte(`{"other":1}`), 0600); err != nil {
				t.Fatal(err)
			}
			if v.Account(token) == nil {
				t.Fatal("a repaired list should be picked up without restart")
			}
		})
	}
}

func TestRevocationClockAndConcurrentWriters(t *testing.T) {
	dir := t.TempDir()
	v := NewVerifier(secreto, 24*time.Hour, dir)
	now := time.Now().Truncate(time.Millisecond)
	v.now = func() time.Time { return now }
	marks := fmt.Sprintf(`{"sub-pruebas":%d,"other":%d}`, now.UnixMilli()+1000, now.UnixMilli())
	if err := os.WriteFile(v.archivo(), []byte(marks), 0600); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for i := 0; i < 12; i++ {
		wg.Go(func() {
			if v.Revocar(fmt.Sprintf("person-%d", i)) != nil {
				t.Error("revocation failed")
			}
		})
	}
	wg.Wait()
	if err := v.Revocar("sub-pruebas"); err != nil {
		t.Fatal(err)
	}
	fresh := NewVerifier(secreto, 24*time.Hour, dir)
	fresh.now = v.now
	for i := -2; i < 12; i++ {
		claims := viva()
		claims["iat"] = now.UnixMilli()
		if i == -2 {
			claims["iat"] = now.UnixMilli() + 500
		} else if i == -1 {
			claims["sub"] = "other"
		} else {
			claims["sub"] = fmt.Sprintf("person-%d", i)
		}
		if fresh.Account(acunar(t, claims, secreto)) != nil {
			t.Fatalf("lost revocation %d after restart", i)
		}
	}
}

func TestPruneRevocationsIdleCutoffAndCacheRepair(t *testing.T) {
	v := NewVerifier(secreto, 24*time.Hour, t.TempDir())
	now := time.Now().Truncate(time.Millisecond)
	v.now = func() time.Time { return now }
	path := v.archivo()
	if err := v.PruneRevocations(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(path); !os.IsNotExist(err) {
		t.Fatal("created an empty first-install file")
	}
	token := acunar(t, viva(), secreto)
	cutoff := now.Add(-RevocationTTL).UnixMilli()
	if err := os.WriteFile(path, []byte(fmt.Sprintf(`{"at":%d,"new":%d,"old":%d}`, cutoff, cutoff+1, cutoff-1)), 0600); err != nil {
		t.Fatal(err)
	}
	if err := v.PruneRevocations(); err != nil {
		t.Fatal(err)
	}
	want := fmt.Sprintf(`{"new":%d}`, cutoff+1)
	data, err := os.ReadFile(path)
	if err != nil || string(data) != want {
		t.Fatal("wrong retention at 25 hours")
	}
	before, err := os.Stat(path)
	if err != nil || before.Mode().Perm() != 0600 {
		t.Fatal("incorrect permissions")
	}
	if err := v.PruneRevocations(); err != nil {
		t.Fatal(err)
	}
	if again, _ := os.Stat(path); !os.SameFile(before, again) {
		t.Fatal("stable file rewritten")
	}
	if v.Account(token) == nil {
		t.Fatal("valid account")
	}
	if err := os.WriteFile(path, []byte("["), 0600); err != nil {
		t.Fatal(err)
	}
	if v.Account(token) != nil || v.PruneRevocations() == nil {
		t.Fatal("bad list accepted from warm cache")
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if v.Account(token) != nil || v.Revocar("other") == nil {
		t.Fatal("missing known list treated as first install")
	}
	now = now.Add(time.Millisecond)
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	if err := v.PruneRevocations(); err != nil {
		t.Fatal(err)
	}
	if raw, err := os.ReadFile(path); err != nil || string(raw) != "{}" || v.Account(token) == nil {
		t.Fatal("did not recover after repair")
	}
}
