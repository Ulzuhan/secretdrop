//go:build !unix

package auth

import "os"

func regularRevocations(info os.FileInfo) bool      { return info.Mode().IsRegular() }
func openRevocations(path string) (*os.File, error) { return os.Open(path) }
func syncRevocations(dir string) error              { return nil }
