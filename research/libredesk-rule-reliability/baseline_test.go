package lab

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"sync"
	"testing"
	"time"
)

func waitFor(t *testing.T, ch <-chan struct{}, name string) {
	t.Helper()
	select {
	case <-ch:
	case <-time.After(5 * time.Second):
		t.Fatalf("timeout: %s", name)
	}
}
func TestQueueSaturation(t *testing.T) {
	b := NewBaseline(10000)
	// Stop consumption entirely: controlled overload, not a throughput benchmark.
	for i := 0; i < 12000; i++ {
		b.Submit(Event{ID: fmt.Sprint(i), Actor: 2})
	}
	if len(b.Queue) != 10000 || b.dropped.Load() != 2000 {
		t.Fatalf("got depth=%d drop=%d", len(b.Queue), b.dropped.Load())
	}
	t.Logf("submitted=12000 accepted=%d dropped=%d loss=16.6667%%", len(b.Queue), b.dropped.Load())
	b.Close()
}
func TestTimerCancelAndClose(t *testing.T) {
	b := NewBaseline(1)
	b.Submit(Event{ID: "fill", Actor: 2})
	ctx, cancel := context.WithCancel(context.Background())
	entered := make(chan struct{})
	done := make(chan any, 1)
	go func() { defer func() { done <- recover() }(); close(entered); b.Tick() }()
	waitFor(t, entered, "tick entry")
	cancel()
	select {
	case r := <-done:
		t.Fatalf("timer unexpectedly returned %v", r)
	case <-time.After(30 * time.Millisecond):
	}
	b.Close()
	select {
	case r := <-done:
		if r == nil || !strings.Contains(fmt.Sprint(r), "send on closed channel") {
			t.Fatalf("expected panic, got %v", r)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("timer did not return")
	}
	// Counterfactual: cancelable send to full queue returns an explicit error.
	q := make(chan Event, 1)
	q <- Event{}
	if err := SendTimer(ctx, q); !errors.Is(err, context.Canceled) {
		t.Fatalf("got %v", err)
	}
	t.Log("full queue: timer did not return after cancellation; closing queue caused send on closed channel; cancelable alternative returned context.Canceled")
}
func TestCancelThenAccept(t *testing.T) {
	b := NewBaseline(10000)
	ctx, cancel := context.WithCancel(context.Background())
	b.Start(ctx, 1, func(Event) { t.Error("unexpected execution") })
	cancel()
	b.workers.Wait() // exact condition: worker already exited, ingress still open.
	for i := 0; i < 500; i++ {
		b.Submit(Event{ID: fmt.Sprint(i), Actor: 2})
	}
	b.Close()
	if len(b.Queue) != 500 || b.dropped.Load() != 0 {
		t.Fatal("unexpected backlog")
	}
	t.Logf("accepted after worker exit=%d processed=0 rejected=0", len(b.Queue))
}

// Child process isolates an intentionally stuck goroutine; the parent kills it.
func TestCloseReentrantDeadlock(t *testing.T) {
	if os.Getenv("LAB_CLOSE_CHILD") == "1" {
		b := NewBaseline(1)
		entered := make(chan struct{})
		proceed := make(chan struct{})
		b.Start(context.Background(), 1, func(Event) {
			close(entered)
			<-proceed
			fmt.Println("HOOK_ATTEMPT")
			b.Submit(Event{Actor: 1, Aggregate: "case"})
			fmt.Println("HOOK_RETURN")
		})
		b.Submit(Event{Actor: 2, Aggregate: "case"})
		<-entered
		go func() { b.Close(); fmt.Println("CLOSE_RETURN") }()
		// Worker owns the only event. Closed-channel observation proves Close
		// has reached close(queue) while holding its write lock.
		_, ok := <-b.Queue
		if ok {
			panic("unexpected item")
		}
		close(proceed)
		time.Sleep(750 * time.Millisecond)
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestCloseReentrantDeadlock$", "-test.v")
	cmd.Env = append(os.Environ(), "LAB_CLOSE_CHILD=1", "GORACE=atexit_sleep_ms=0")
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("child failed: %v %s", err, out)
	}
	s := string(out)
	if !strings.Contains(s, "HOOK_ATTEMPT") || strings.Contains(s, "HOOK_RETURN") || strings.Contains(s, "CLOSE_RETURN") {
		t.Fatalf("unexpected trace: %s", s)
	}
	t.Log("child observed close(queue) and attempted callback; neither callback nor Close returned during 750ms observation; child exited to isolate blocked goroutines")
}
func TestConcurrentSnapshotsAndSuppression(t *testing.T) {
	// Forced happens-before schedule. Mutexes deliberately prevent a Go data race.
	var mu sync.Mutex
	status := "open"
	read := func() string { mu.Lock(); defer mu.Unlock(); return status }
	write := func(s string) { mu.Lock(); defer mu.Unlock(); status = s }
	aRead := make(chan struct{})
	bRead := make(chan struct{})
	aWrite := make(chan struct{})
	bWrite := make(chan struct{})
	var a, b Event
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		a.Before = read()
		close(aRead)
		<-bRead
		write("pending")
		close(aWrite)
		<-bWrite
		a.After = read()
	}()
	go func() {
		defer wg.Done()
		<-aRead
		b.Before = read()
		close(bRead)
		<-aWrite
		write("closed")
		b.After = read()
		close(bWrite)
	}()
	wg.Wait()
	if a.Before != "open" || b.Before != "open" || a.After != "closed" || b.After != "closed" {
		t.Fatalf("unexpected a=%+v b=%+v", a, b)
	}
	t.Logf("A requested pending, event=%s→%s; B requested closed, event=%s→%s; actual transitions=open→pending→closed", a.Before, a.After, b.Before, b.After)
	e := NewBaseline(8)
	e.Suppress("x")
	e.Suppress("x")
	e.Submit(Event{ID: "self", Aggregate: "x", Actor: 1})
	e.Submit(Event{ID: "independent-system", Aggregate: "x", Actor: 1})
	e.Submit(Event{ID: "agent", Aggregate: "x", Actor: 2})
	e.Unsuppress("x")
	e.Submit(Event{ID: "still-suppressed", Aggregate: "x", Actor: 1})
	e.Unsuppress("x")
	e.Submit(Event{ID: "after", Aggregate: "x", Actor: 1})
	if len(e.Queue) != 2 || (<-e.Queue).ID != "agent" || (<-e.Queue).ID != "after" {
		t.Fatal("wrong suppression model")
	}
	t.Log("refcount=2→1→0; accepted=agent,after; suppressed=self,independent-system,still-suppressed")
}
func TestSameAggregateOutOfOrder(t *testing.T) {
	b := NewBaseline(2)
	oldStarted := make(chan struct{})
	newDone := make(chan struct{})
	oldDone := make(chan struct{})
	var mu sync.Mutex
	var order []string
	b.Start(context.Background(), 2, func(e Event) {
		if e.ID == "old" {
			close(oldStarted)
			<-newDone
		}
		mu.Lock()
		order = append(order, e.ID)
		mu.Unlock()
		if e.ID == "new" {
			close(newDone)
		} else {
			close(oldDone)
		}
	})
	b.Submit(Event{ID: "old", Aggregate: "x", Actor: 2, Version: 1})
	waitFor(t, oldStarted, "old start")
	b.Submit(Event{ID: "new", Aggregate: "x", Actor: 2, Version: 2})
	waitFor(t, oldDone, "old done")
	b.Close()
	if strings.Join(order, ",") != "new,old" {
		t.Fatalf("order=%v", order)
	}
	t.Logf("enqueue old,new; completion=%v", order)
}
func TestActionPartialFailure(t *testing.T) {
	b := NewBaseline(1)
	var history []string
	var externalCalls int
	actions := []func() error{
		func() error { history = append(history, "status committed"); return nil },
		func() error {
			history = append(history, "reply attempted")
			externalCalls++
			return errors.New("lost reply response")
		},
		func() error { history = append(history, "tag committed"); return nil },
	}
	failed := b.ExecuteFirstMatch(Event{Aggregate: "x"}, actions)
	if failed != 1 || len(history) != 3 || b.suppressed("x") {
		t.Fatalf("failed=%d history=%v", failed, history)
	}
	// Manual whole-rule replay is a hypothetical recovery, not upstream automatic retry.
	b.ExecuteFirstMatch(Event{Aggregate: "x"}, actions)
	if externalCalls != 2 {
		t.Fatal("replay not exercised")
	}
	t.Logf("first rule: A committed, B returned error after side effect, C still committed; whole-rule replay (hypothetical): external attempts=%d", externalCalls)
}
