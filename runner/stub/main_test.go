package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"reflect"
	"strings"
	"testing"
	"time"
)

const valid = `{"run_id":"r1","experiment":"go-errgroup-cancellation","revision":"v1","timeout_ms":60000}`

func eventsFrom(t *testing.T, b []byte) []event {
	t.Helper()
	d := json.NewDecoder(bytes.NewReader(b))
	var es []event
	for {
		var e event
		err := d.Decode(&e)
		if err == io.EOF {
			return es
		}
		if err != nil {
			t.Fatal(err)
		}
		es = append(es, e)
	}
}
func states(es []event) []string {
	var ss []string
	for _, e := range es {
		ss = append(ss, e.State)
	}
	return ss
}
func TestContractValidation(t *testing.T) {
	cases := []struct{ name, line string }{
		{"malformed", "{"}, {"null", "null"}, {"array", "[]"}, {"missing", "{}"},
		{"blank id", strings.Replace(valid, "r1", "   ", 1)},
		{"unknown experiment", strings.Replace(valid, "go-errgroup-cancellation", "../../bin/sh", 1)},
		{"wrong revision", strings.Replace(valid, `"v1"`, `"v2"`, 1)},
		{"too short", strings.Replace(valid, "60000", "999", 1)},
		{"too long", strings.Replace(valid, "60000", "120001", 1)},
		{"noninteger", strings.Replace(valid, "60000", "1000.5", 1)},
		{"null field", strings.Replace(valid, "60000", "null", 1)},
		{"unknown field", strings.Replace(valid, "}", `,"command":"sh"}`, 1)},
		{"environment", strings.Replace(valid, "}", `,"env":{"PATH":"/tmp"}}`, 1)},
		{"duplicate", strings.Replace(valid, "}", `,"revision":"v1"}`, 1)},
		{"case alias", strings.Replace(valid, "run_id", "RUN_ID", 1)},
		{"trailing", valid + ` {}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var out bytes.Buffer
			called := false
			err := serve(context.Background(), strings.NewReader(tc.line+"\n"), &out, func(context.Context, fixture) (string, string, *result) { called = true; return "succeeded", "", nil })
			if err != nil {
				t.Fatal(err)
			}
			es := eventsFrom(t, out.Bytes())
			if called || !reflect.DeepEqual(states(es), []string{"failed"}) {
				t.Fatalf("executor called=%v, events=%+v", called, es)
			}
		})
	}
	for _, n := range []int{1000, 120000} {
		if _, err := validate(request{"r1", "go-errgroup-cancellation", "v1", n}); err != nil {
			t.Fatal(err)
		}
	}
}
func TestSequentialEvents(t *testing.T) {
	var out bytes.Buffer
	count := 0
	err := serve(context.Background(), strings.NewReader(valid+"\n"+strings.Replace(valid, "r1", "r2", 1)+"\n"), &out, func(ctx context.Context, f fixture) (string, string, *result) {
		count++
		if _, ok := ctx.Deadline(); !ok {
			t.Error("missing deadline")
		}
		return "succeeded", "", &result{Reason: "accepted"}
	})
	if err != nil || count != 2 {
		t.Fatalf("count=%d err=%v", count, err)
	}
	es := eventsFrom(t, out.Bytes())
	if !reflect.DeepEqual(states(es), []string{"queued", "running", "succeeded", "queued", "running", "succeeded"}) {
		t.Fatal(es)
	}
	for i, e := range es {
		want := "r1"
		if i >= 3 {
			want = "r2"
		}
		if e.RunID != want {
			t.Fatal(e)
		}
		if i%3 == 2 && (e.Result == nil || e.Result.Reason != "accepted") {
			t.Fatal(e)
		}
	}
}
func TestCancelStopsAdmission(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var out bytes.Buffer
	calls := 0
	err := serve(ctx, strings.NewReader(valid+"\n"+valid+"\n"), &out, func(ctx context.Context, f fixture) (string, string, *result) {
		calls++
		cancel()
		<-ctx.Done()
		return interrupted(ctx, initialResult(f.checks))
	})
	if err != nil || calls != 1 || !reflect.DeepEqual(states(eventsFrom(t, out.Bytes())), []string{"queued", "running", "cancelled"}) {
		t.Fatalf("calls=%d err=%v out=%s", calls, err, out.String())
	}
}
func TestIdleCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	r, w := io.Pipe()
	defer r.Close()
	defer w.Close()
	done := make(chan error, 1)
	go func() { done <- serve(ctx, r, io.Discard, executeLocal) }()
	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(time.Second):
		t.Fatal("idle serve failed to stop")
	}
}

type brokenWriter struct{}

func (brokenWriter) Write([]byte) (int, error) { return 0, io.ErrClosedPipe }
func TestOutputFailurePreventsExecution(t *testing.T) {
	called := false
	err := serve(context.Background(), strings.NewReader(valid), brokenWriter{}, func(context.Context, fixture) (string, string, *result) { called = true; return "succeeded", "", nil })
	if called || !errors.Is(err, io.ErrClosedPipe) {
		t.Fatalf("called=%v err=%v", called, err)
	}
}
func TestOversizedInput(t *testing.T) {
	err := serve(context.Background(), strings.NewReader(strings.Repeat("x", 65537)), io.Discard, executeLocal)
	if err == nil {
		t.Fatal("oversized input accepted")
	}
}
