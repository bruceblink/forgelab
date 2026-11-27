//go:build linux

package main

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestStageArtifact(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(t.TempDir(), "fixture")
	data := []byte("known executable bytes")
	if err := os.WriteFile(src, data, 0600); err != nil {
		t.Fatal(err)
	}
	sum := fmt.Sprintf("%x", sha256.Sum256(data))
	target, err := stageArtifact(dir, src, sum)
	if err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(target)
	if err != nil || string(got) != string(data) {
		t.Fatalf("got %q err=%v", got, err)
	}
	for _, digest := range []string{"", strings.Repeat("0", 64)} {
		if _, err := stageArtifact(t.TempDir(), src, digest); err == nil {
			t.Fatal("invalid digest accepted")
		}
	}
	if _, err := stageArtifact(t.TempDir(), src+"-missing", sum); err == nil {
		t.Fatal("missing fixture accepted")
	}
}

// A helper process, reachable only from the test executable. Production has no
// request-controlled executable, arguments, environment or test-helper mode.
func TestProcessHelper(t *testing.T) {
	idx := -1
	for i, a := range os.Args {
		if a == "--" {
			idx = i
			break
		}
	}
	if idx < 0 {
		return
	}
	mode := os.Args[idx+1]
	switch mode {
	case "pass":
		fmt.Println("--- PASS: TestExpected (0.00s)")
		os.Exit(0)
	case "fail":
		fmt.Println("--- FAIL: TestExpected (0.00s)")
		os.Exit(1)
	case "empty":
		os.Exit(0)
	case "duplicate":
		fmt.Println("--- PASS: TestExpected (0.00s)\n--- PASS: TestExpected (0.00s)")
		os.Exit(0)
	case "skipped":
		fmt.Println("--- SKIP: TestExpected (0.00s)")
		os.Exit(0)
	case "flood":
		fmt.Println("--- PASS: TestExpected (0.00s)")
		fmt.Print(strings.Repeat("a", maxOutput+1))
		os.Exit(0)
	case "block":
		c, err := net.Dial("unix", os.Args[idx+2])
		if err != nil {
			os.Exit(2)
		}
		fmt.Fprintln(c, os.Getpid())
		c.Close()
		time.Sleep(time.Hour)
		os.Exit(2)
	default:
		os.Exit(3)
	}
}
func helperArgs(mode string, extra ...string) []string {
	return append([]string{"-test.run=^TestProcessHelper$", "--", mode}, extra...)
}
func TestCommandEvidence(t *testing.T) {
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		mode, state, reason, check string
		code                       int
	}{{"pass", "succeeded", "accepted", "passed", 0}, {"fail", "failed", "process_error", "failed", 1}, {"empty", "failed", "incomplete_acceptance", "not_run", 0}, {"duplicate", "failed", "incomplete_acceptance", "invalid", 0}, {"skipped", "failed", "incomplete_acceptance", "skipped", 0}, {"flood", "failed", "incomplete_acceptance", "passed", 0}} {
		t.Run(tc.mode, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			state, _, r := runCommand(ctx, t.TempDir(), exe, helperArgs(tc.mode), initialResult([]string{"TestExpected"}))
			if state != tc.state || r.Reason != tc.reason || r.Checks[0].State != tc.check || r.ExitCode == nil || *r.ExitCode != tc.code || r.OutputTruncated != (tc.mode == "flood") || len(r.Output) > maxOutput {
				t.Fatalf("state=%s reason=%s result=%+v", state, r.Reason, r)
			}
		})
	}
}
func TestStartFailure(t *testing.T) {
	s, _, r := runCommand(context.Background(), t.TempDir(), "/does-not-exist-forgelab", nil, initialResult([]string{"TestExpected"}))
	if s != "failed" || r.Reason != "start_error" || r.ExitCode != nil {
		t.Fatal(s, r)
	}
}
func TestCancelledBeforeStart(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	s, _, r := runCommand(ctx, t.TempDir(), "/does-not-exist-forgelab", nil, initialResult(nil))
	if s != "cancelled" || r.ExitCode != nil {
		t.Fatal(s, r)
	}
}

func TestCancelAndTimeoutReapChild(t *testing.T) {
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	for _, mode := range []string{"cancelled", "timeout"} {
		t.Run(mode, func(t *testing.T) {
			// Short socket path for Linux sockaddr_un. Readiness is a real handshake.
			dir, err := os.MkdirTemp("", "fl-test-")
			if err != nil {
				t.Fatal(err)
			}
			defer os.RemoveAll(dir)
			sock := filepath.Join(dir, "s")
			l, err := net.ListenUnix("unix", &net.UnixAddr{Name: sock, Net: "unix"})
			if err != nil {
				t.Fatal(err)
			}
			defer l.Close()
			l.SetDeadline(time.Now().Add(5 * time.Second))
			var ctx context.Context
			var cancel context.CancelFunc
			if mode == "timeout" {
				ctx, cancel = context.WithTimeout(context.Background(), time.Second)
			} else {
				ctx, cancel = context.WithTimeout(context.Background(), 5*time.Second)
			}
			defer cancel()
			type outcome struct {
				s string
				r *result
			}
			done := make(chan outcome, 1)
			go func() {
				s, _, r := runCommand(ctx, dir, exe, helperArgs("block", sock), initialResult([]string{"TestExpected"}))
				done <- outcome{s, r}
			}()
			c, err := l.AcceptUnix()
			if err != nil {
				t.Fatal(err)
			}
			c.SetReadDeadline(time.Now().Add(time.Second))
			var pid int
			_, err = fmt.Fscan(c, &pid)
			c.Close()
			if err != nil || pid <= 0 {
				t.Fatalf("pid=%d err=%v", pid, err)
			}
			if mode == "cancelled" {
				cancel()
			}
			select {
			case o := <-done:
				if o.s != mode || o.r.ExitCode == nil || *o.r.ExitCode != -1 {
					t.Fatalf("state=%s result=%+v", o.s, o.r)
				}
				if err := syscall.Kill(pid, 0); !errors.Is(err, syscall.ESRCH) {
					t.Fatalf("child %d still exists: %v", pid, err)
				}
			case <-time.After(6 * time.Second):
				t.Fatal("child did not exit and get reaped")
			}
		})
	}
}
func TestBoundedWriter(t *testing.T) {
	var out boundedOutput
	n, err := io.WriteString(&out, strings.Repeat("x", maxOutput+5))
	if n != maxOutput+5 || err != nil || !out.truncated || out.buf.Len() != maxOutput {
		t.Fatal(n, err, out.truncated, out.buf.Len())
	}
}
