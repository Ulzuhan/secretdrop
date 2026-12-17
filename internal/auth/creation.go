package auth

import (
	"crypto/hmac"
	"strconv"
	"strings"
)

// CreationTicket autoriza una única dirección de escritura para una cuenta.
// El prefijo y los separadores no pertenecen al alfabeto de las sesiones.
// No es una sesión, una clave de descifrado ni un sustituto de la cookie.
func (v *Verifier) CreationTicket(owner, id string, until int64) string {
	deadline := strconv.FormatInt(until, 10)
	return deadline + "." + v.firmar("secretdrop.create.v1\x00"+deadline+"\x00"+id+"\x00"+owner)
}

func (v *Verifier) CreationDeadline(owner, id, ticket string) (int64, bool) {
	if len(v.secret) == 0 || owner == "" || len(ticket) > 80 {
		return 0, false
	}
	raw, _, ok := strings.Cut(ticket, ".")
	until, err := strconv.ParseInt(raw, 10, 64)
	if !ok || err != nil || until <= 0 {
		return 0, false
	}
	expected := v.CreationTicket(owner, id, until)
	return until, hmac.Equal([]byte(expected), []byte(ticket))
}
