package admission

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const (
	childKey   = "FL_SQLITE_ADMISSION_CHILD"
	pathKey    = "FL_SQLITE_ADMISSION_PATH"
	childLimit = 8192
	crashExit  = 73
)

func must(t *testing.T, stage string, err error) {
	t.Helper()
	if err != nil {
		t.Fatalf("%s: %v", stage, err)
	}
}

func check(t *testing.T, condition bool, format string, args ...any) {
	t.Helper()
	if !condition {
		t.Fatalf(format, args...)
	}
}

func evidence(t *testing.T, event string, data any) {
	t.Helper()
	b, err := json.Marshal(map[string]any{"schema": Schema, "check": t.Name(), "event": event, "data": data})
	must(t, "encode evidence", err)
	check(t, len(b) <= 8192, "evidence exceeds 8192 bytes")
	t.Logf("ADMISSION %s", b)
}

// Combined stdout/stderr share this writer. os/exec serializes writes when
// stdout and stderr are the same comparable writer. Keep output bounded.
type boundedBuffer struct {
	buf       bytes.Buffer
	truncated bool
}

func (b *boundedBuffer) Write(p []byte) (int, error) {
	n := len(p)
	left := childLimit - b.buf.Len()
	if len(p) > left {
		b.truncated = true
		p = p[:left]
	}
	_, _ = b.buf.Write(p)
	return n, nil
}

type childResult struct {
	Exit   int    `json:"exit"`
	Output string `json:"output"`
}

func child(t *testing.T, mode, path string, expectedExit int) childResult {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	exe, err := os.Executable()
	must(t, "resolve test executable", err)
	cmd := exec.CommandContext(ctx, exe, "-test.run=^"+t.Name()+"$", "-test.count=1", "-test.timeout=8s")
	// Never inherit the child selector. The child has only the one test name
	// and private temporary path selected by the parent.
	for _, v := range os.Environ() {
		if !strings.HasPrefix(v, childKey+"=") && !strings.HasPrefix(v, pathKey+"=") {
			cmd.Env = append(cmd.Env, v)
		}
	}
	cmd.Env = append(cmd.Env, childKey+"="+mode, pathKey+"="+path)
	cmd.WaitDelay = time.Second
	out := &boundedBuffer{}
	cmd.Stdout = out
	cmd.Stderr = out
	err = cmd.Run()
	check(t, ctx.Err() == nil, "child %s timed out: %v", mode, ctx.Err())
	check(t, !out.truncated, "child %s output exceeded budget", mode)
	exit := 0
	if err != nil {
		var e *exec.ExitError
		check(t, errors.As(err, &e), "child %s start/wait failed: %v", mode, err)
		exit = e.ExitCode()
	}
	r := childResult{exit, out.buf.String()}
	evidence(t, "child_exit", map[string]any{"mode": mode, "exit": exit, "output": r.Output})
	check(t, exit == expectedExit, "child %s exit=%d, expected=%d", mode, exit, expectedExit)
	return r
}

func childPath(t *testing.T, name string, allowed ...string) (mode, path string) {
	t.Helper()
	mode = os.Getenv(childKey)
	if mode == "" {
		return "", ""
	}
	valid := false
	for _, m := range allowed {
		if mode == m {
			valid = true
		}
	}
	check(t, valid, "unexpected child selector %q for %s", mode, t.Name())
	path = os.Getenv(pathKey)
	check(t, filepath.IsAbs(path) && filepath.Base(path) == name, "invalid child path")
	return
}

func sqlContext(t *testing.T) context.Context {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	t.Cleanup(cancel)
	return ctx
}

func pathSize(t *testing.T, path string) int64 {
	t.Helper()
	info, err := os.Stat(path)
	must(t, "stat "+filepath.Base(path), err)
	check(t, info.Mode().IsRegular(), "not a regular file: %s", filepath.Base(path))
	return info.Size()
}

func marker(mode string) string { return fmt.Sprintf("FL_SQLITE_CHILD_%s_OK", mode) }
func requireMarker(t *testing.T, r childResult, mode string) {
	t.Helper()
	found := 0
	for _, line := range strings.Split(r.Output, "\n") {
		if strings.TrimSpace(line) == marker(mode) {
			found++
		}
	}
	check(t, found == 1, "missing/duplicate child completion marker for %s", mode)
}
