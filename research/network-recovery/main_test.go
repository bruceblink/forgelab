//go:build linux && (amd64 || arm64)

package main

import (
	"bytes"
	"errors"
	"io"
	"testing"
	"time"
)

func TestDeadline(t *testing.T) {
	start := time.Now()
	hard := start.Add(45 * time.Second)
	for _, c := range []struct {
		idle   time.Duration
		want   time.Time
		reason string
	}{
		{0, hard, "overall_deadline"},
		{3 * time.Second, start.Add(3 * time.Second), "progress_timeout"},
		{60 * time.Second, hard, "overall_deadline"},
	} {
		d, r := nextDeadline(hard, start, c.idle)
		if !d.Equal(c.want) || r != c.reason {
			t.Fatalf("got %v %s", d, r)
		}
	}
	d, r := nextDeadline(hard, start.Add(44*time.Second), 3*time.Second)
	if !d.Equal(hard) || r != "overall_deadline" {
		t.Fatal("progress must not extend hard deadline")
	}
}

type shortWriter struct{ bytes.Buffer }

func (w *shortWriter) Write(b []byte) (int, error) {
	if len(b) > 2 {
		b = b[:2]
	}
	return w.Buffer.Write(b)
}

type zeroWriter struct{}

func (zeroWriter) Write([]byte) (int, error) { return 0, nil }

func TestWriteAll(t *testing.T) {
	w := &shortWriter{}
	if err := writeAll(w, []byte("abcdef")); err != nil || w.String() != "abcdef" {
		t.Fatalf("%q %v", w.String(), err)
	}
	if !errors.Is(writeAll(zeroWriter{}, []byte("x")), io.ErrShortWrite) {
		t.Fatal("zero write not detected")
	}
}

func TestPayload(t *testing.T) {
	a, b := make([]byte, 4096), make([]byte, 4096)
	fillPayload(a, 1)
	fillPayload(b, 1)
	if !bytes.Equal(a, b) {
		t.Fatal("not deterministic")
	}
	fillPayload(b, 2)
	if bytes.Equal(a, b) {
		t.Fatal("sequence not included")
	}
}
