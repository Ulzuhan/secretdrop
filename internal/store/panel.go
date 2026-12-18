package store

import (
	"errors"
	"os"
	"sort"
)

// Link sólo contiene los datos que el panel puede enseñar al titular.
// No usar Meta en este contrato, ni siquiera con los campos a cero.
type Link struct {
	ID        string `json:"id"`
	CreatedAt int64  `json:"createdAt"`
	ExpiresAt int64  `json:"expiresAt"`
	MaxViews  int    `json:"maxViews"`
	ViewCount int    `json:"viewCount"`
	State     string `json:"state"`
	ClosedAt  int64  `json:"closedAt,omitempty"`
}

func (m Meta) summary(now int64) Link {
	v := Link{ID: m.ID, CreatedAt: m.CreatedAt, ExpiresAt: m.ExpiresAt, MaxViews: m.MaxViews, ViewCount: m.ViewCount}
	switch {
	case m.Revoked:
		v.State, v.ClosedAt = "revoked", m.BurnedAt
	case m.Burned || m.ViewCount >= m.MaxViews:
		v.State, v.ClosedAt = "spent", m.BurnedAt
	case m.ExpiresAt <= now:
		v.State, v.ClosedAt = "expired", m.ExpiresAt
	case m.ViewCount > 0:
		v.State = "opened"
	default:
		v.State = "unopened"
	}
	return v
}

// Panel lista también las lápidas vigentes. Un enlace recién caducado puede
// aparecer cerrado hasta el barrido. No se crea ningún historial adicional.
func (s *Store) Panel(owner string) []Link {
	result := make([]Link, 0)
	if owner == "" {
		return result
	}
	s.mu.RLock()
	now := s.now().UnixMilli()
	for _, m := range s.index {
		if m.Owner == owner && !(m.Burned && m.due(now)) {
			result = append(result, m.summary(now))
		}
	}
	s.mu.RUnlock()
	sort.Slice(result, func(i, j int) bool {
		if result[i].CreatedAt == result[j].CreatedAt {
			return result[i].ID < result[j].ID
		}
		return result[i].CreatedAt > result[j].CreatedAt
	})
	return result
}

// Revoke compite con Consume, el reintento y el barrido bajo el mismo bloqueo.
// Una segunda petición devuelve la misma marca sin prolongar su retención.
func (s *Store) Revoke(owner, id string) (Link, error) {
	if owner == "" || !ValidID(id) {
		return Link{}, ErrNotFound
	}
	lock := s.lockFor(id)
	lock.Lock()
	defer lock.Unlock()
	m, err := s.load(id)
	if errors.Is(err, os.ErrNotExist) {
		return Link{}, ErrNotFound
	}
	if err != nil {
		return Link{}, ErrStorage
	}
	if m.Owner != owner {
		return Link{}, ErrNotFound
	}
	now := s.now().UnixMilli()
	switch {
	case m.Burned && m.due(now):
		return Link{}, ErrNotFound
	case m.Revoked:
		return m.summary(now), nil
	case m.Burned || m.ViewCount >= m.MaxViews:
		return Link{}, ErrBurned
	case m.ExpiresAt <= now:
		return Link{}, ErrExpired
	}
	m.IV, m.Ciphertext = "", ""
	m.ReadProofs = [10]string{}
	m.Burned, m.BurnedAt, m.Revoked = true, now, true
	if err := s.escribir(m); err != nil {
		return Link{}, ErrStorage
	}
	return m.summary(now), nil
}
