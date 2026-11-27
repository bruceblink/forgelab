//go:build linux

package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"
)

const maxOutput = 64 * 1024
const maxArtifact = 32 * 1024 * 1024

type check struct {
	Name  string `json:"name"`
	State string `json:"state"`
}
type result struct {
	Reason          string  `json:"reason"`
	DurationMS      int64   `json:"duration_ms"`
	ExitCode        *int    `json:"exit_code"`
	ArtifactSHA256  string  `json:"artifact_sha256,omitempty"`
	Checks          []check `json:"checks"`
	Output          string  `json:"output,omitempty"`
	OutputTruncated bool    `json:"output_truncated"`
}

type boundedOutput struct {
	buf       bytes.Buffer
	truncated bool
}

func (b *boundedOutput) Write(p []byte) (int, error) {
	n := len(p)
	left := maxOutput - b.buf.Len()
	if n > left {
		p = p[:left]
		b.truncated = true
	}
	_, _ = b.buf.Write(p)
	return n, nil
}

// All files originate from the trusted installation, not the request. Copy to
// a private directory before execution, and hash the actual bytes to execute.
func stageArtifact(dir, source, digest string) (string, error) {
	decoded, err := hex.DecodeString(digest)
	if err != nil || len(decoded) != sha256.Size {
		return "", errors.New("runner has no build-time fixture digest")
	}
	src, err := os.Open(source)
	if err != nil {
		return "", fmt.Errorf("fixture unavailable: %w", err)
	}
	defer src.Close()
	info, err := src.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxArtifact {
		return "", errors.New("fixture is not a bounded regular file")
	}
	target := filepath.Join(dir, "fixture.test")
	dst, err := os.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0700)
	if err != nil {
		return "", err
	}
	h := sha256.New()
	n, copyErr := io.Copy(io.MultiWriter(dst, h), io.LimitReader(src, maxArtifact+1))
	closeErr := dst.Close()
	if copyErr != nil {
		return "", copyErr
	}
	if closeErr != nil {
		return "", closeErr
	}
	if n > maxArtifact || !bytes.Equal(h.Sum(nil), decoded) {
		return "", errors.New("fixture digest mismatch")
	}
	return target, nil
}

func initialResult(names []string) *result {
	r := &result{Checks: make([]check, 0, len(names))}
	for _, n := range names {
		r.Checks = append(r.Checks, check{n, "not_run"})
	}
	return r
}

func executeLocal(ctx context.Context, f fixture) (state, message string, r *result) {
	start := time.Now()
	r = initialResult(f.checks)
	defer func() { r.DurationMS = time.Since(start).Milliseconds() }()
	fail := func(reason string, err error) (string, string, *result) {
		r.Reason = reason
		return "failed", err.Error(), r
	}
	if ctx.Err() != nil {
		return interrupted(ctx, r)
	}
	exe, err := os.Executable()
	if err != nil {
		return fail("artifact_error", err)
	}
	dir, err := os.MkdirTemp("", "forgelab-run-")
	if err != nil {
		return fail("artifact_error", err)
	}
	defer func() {
		if err := os.RemoveAll(dir); err != nil {
			r.Reason = "cleanup_error"
			state = "failed"
			message = "temporary workspace cleanup failed"
		}
	}()
	binary, err := stageArtifact(dir, filepath.Join(filepath.Dir(exe), f.filename), f.digest)
	if ctx.Err() != nil {
		return interrupted(ctx, r)
	}
	if err != nil {
		return fail("artifact_error", err)
	}
	r.ArtifactSHA256 = f.digest
	args := []string{"-test.v", "-test.run=^(" + strings.Join(f.checks, "|") + ")$", "-test.count=1", "-test.timeout=0"}
	return runCommand(ctx, dir, binary, args, r)
}

func interrupted(ctx context.Context, r *result) (string, string, *result) {
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		r.Reason = "deadline_exceeded"
		return "timeout", "execution deadline exceeded", r
	}
	r.Reason = "cancelled"
	return "cancelled", "execution cancelled", r
}

// CommandContext invokes Cancel on deadline/parent cancellation. The child is
// the leader of a fresh process group. Wait is synchronous and reaps that child
// before any terminal event is emitted. WaitDelay bounds inherited pipe drain.
// This is process supervision, not a security boundary for hostile descendants.
func runCommand(ctx context.Context, dir, binary string, args []string, r *result) (string, string, *result) {
	if ctx.Err() != nil {
		return interrupted(ctx, r)
	}
	cmd := exec.CommandContext(ctx, binary, args...)
	cmd.Dir = dir
	cmd.Env = []string{"LANG=C", "LC_ALL=C", "TZ=UTC", "GOMAXPROCS=2"}
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error {
		err := syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
		if errors.Is(err, syscall.ESRCH) {
			return os.ErrProcessDone
		}
		return err
	}
	cmd.WaitDelay = time.Second
	var out boundedOutput
	cmd.Stdout = &out
	cmd.Stderr = &out
	if err := cmd.Start(); err != nil {
		if ctx.Err() != nil {
			return interrupted(ctx, r)
		}
		r.Reason = "start_error"
		return "failed", err.Error(), r
	}
	err := cmd.Wait()
	code := cmd.ProcessState.ExitCode()
	r.ExitCode = &code
	r.Output = strings.ToValidUTF8(out.buf.String(), "�")
	r.OutputTruncated = out.truncated
	complete := parseChecks(r)
	if ctx.Err() != nil {
		return interrupted(ctx, r)
	}
	if err != nil {
		r.Reason = "process_error"
		return "failed", err.Error(), r
	}
	if !complete || out.truncated {
		r.Reason = "incomplete_acceptance"
		return "failed", "missing, failed, duplicate or truncated acceptance evidence", r
	}
	r.Reason = "accepted"
	return "succeeded", "all registered acceptance checks passed", r
}

var testLine = regexp.MustCompile(`^--- (PASS|FAIL|SKIP): (Test[A-Za-z0-9_]+) \([^)]*\)$`)

func parseChecks(r *result) bool {
	counts := map[string]int{}
	for _, line := range strings.Split(r.Output, "\n") {
		m := testLine.FindStringSubmatch(line)
		if m == nil {
			continue
		}
		for i := range r.Checks {
			if r.Checks[i].Name == m[2] {
				counts[m[2]]++
				r.Checks[i].State = map[string]string{"PASS": "passed", "FAIL": "failed", "SKIP": "skipped"}[m[1]]
			}
		}
	}
	if len(r.Checks) == 0 {
		return false
	}
	complete := true
	for i := range r.Checks {
		c := &r.Checks[i]
		if counts[c.Name] > 1 {
			c.State = "invalid"
		}
		if counts[c.Name] != 1 || c.State != "passed" {
			complete = false
		}
	}
	return complete
}
