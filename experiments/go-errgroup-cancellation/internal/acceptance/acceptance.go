// Package acceptance contains the same behavioral checks for the solution and
// the intentionally broken starter. Timers are watchdogs, not synchronization.
package acceptance

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"
)

type Runner func(context.Context, []func(context.Context) error) error

const watchdog = time.Second

func receive[T any](t *testing.T, ch <-chan T) T {
	t.Helper()
	timer := time.NewTimer(watchdog)
	defer timer.Stop()
	select {
	case v := <-ch:
		return v
	case <-timer.C:
		t.Fatal("watchdog: expected synchronization event did not arrive")
	}
	var zero T
	return zero
}

func start(t *testing.T, run Runner, tasks ...func(context.Context) error) (<-chan error, context.CancelFunc) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	result := make(chan error, 1)
	done := make(chan struct{})
	go func() { defer close(done); result <- run(ctx, tasks) }()
	t.Cleanup(func() { cancel(); receive(t, done) })
	return result, cancel
}

func CancellationPropagates(t *testing.T, run Runner) {
	sentinel := errors.New("upstream failed")
	ready := make(chan struct{}, 3)
	seen := make(chan error, 3)
	tasks := []func(context.Context) error{func(ctx context.Context) error {
		for i := 0; i < 3; i++ {
			select {
			case <-ready:
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		return sentinel
	}}
	for i := 0; i < 3; i++ {
		tasks = append(tasks, func(ctx context.Context) error {
			ready <- struct{}{}
			<-ctx.Done()
			seen <- ctx.Err()
			return ctx.Err()
		})
	}
	result, _ := start(t, run, tasks...)
	for i := 0; i < 3; i++ {
		if err := receive(t, seen); err != context.Canceled {
			t.Fatalf("worker cancellation = %v", err)
		}
	}
	if err := receive(t, result); err != sentinel {
		t.Fatalf("first error = %v, want %v", err, sentinel)
	}
}

func FirstErrorReturned(t *testing.T, run Runner) {
	first := errors.New("first failure")
	later := errors.New("later failure")
	ready := make(chan struct{})
	result, _ := start(t, run, func(ctx context.Context) error {
		select {
		case <-ready:
			return first
		case <-ctx.Done():
			return ctx.Err()
		}
	}, func(ctx context.Context) error { close(ready); <-ctx.Done(); return later })
	if err := receive(t, result); err != first {
		t.Fatalf("error = %v, want exact first error %v", err, first)
	}
}

func AllWorkersExit(t *testing.T, run Runner) {
	sentinel := errors.New("stop")
	ready := make(chan struct{}, 3)
	cancelled := make(chan struct{}, 3)
	release := make(chan struct{})
	var exited atomic.Int32
	tasks := []func(context.Context) error{func(ctx context.Context) error {
		for i := 0; i < 3; i++ {
			select {
			case <-ready:
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		return sentinel
	}}
	for i := 0; i < 3; i++ {
		tasks = append(tasks, func(ctx context.Context) error {
			defer exited.Add(1)
			ready <- struct{}{}
			<-ctx.Done()
			cancelled <- struct{}{}
			<-release
			return ctx.Err()
		})
	}
	result, _ := start(t, run, tasks...)
	// Release the workers even on assertion failure, before start's cleanup joins.
	released := false
	defer func() {
		if !released {
			close(release)
		}
	}()
	for i := 0; i < 3; i++ {
		receive(t, cancelled)
	}
	select {
	case err := <-result:
		t.Fatalf("run returned before workers were released: %v", err)
	default:
	}
	close(release)
	released = true
	if err := receive(t, result); err != sentinel {
		t.Fatalf("error = %v, want %v", err, sentinel)
	}
	if n := exited.Load(); n != 3 {
		t.Fatalf("run returned with %d/3 workers exited", n)
	}
}

func ParentCancellation(t *testing.T, run Runner) {
	ready := make(chan struct{}, 2)
	var exited atomic.Int32
	worker := func(ctx context.Context) error {
		defer exited.Add(1)
		ready <- struct{}{}
		<-ctx.Done()
		return ctx.Err()
	}
	result, cancel := start(t, run, worker, worker)
	receive(t, ready)
	receive(t, ready)
	cancel()
	if err := receive(t, result); err != context.Canceled {
		t.Fatalf("error = %v, want context.Canceled", err)
	}
	if n := exited.Load(); n != 2 {
		t.Fatalf("%d/2 workers exited", n)
	}
}

func Success(t *testing.T, run Runner) {
	var exited atomic.Int32
	worker := func(context.Context) error { exited.Add(1); return nil }
	result, _ := start(t, run, worker, worker)
	if err := receive(t, result); err != nil {
		t.Fatal(err)
	}
	if n := exited.Load(); n != 2 {
		t.Fatalf("%d/2 workers exited", n)
	}
}
