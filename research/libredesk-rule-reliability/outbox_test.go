package lab

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

var bg = context.Background()
var clock = time.Unix(1700000000, 0)

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
func openTest(t *testing.T, path string) *Store {
	t.Helper()
	s, err := Open(path)
	must(t, err)
	return s
}
func count(t *testing.T, s *Store, q string) int {
	t.Helper()
	var n int
	must(t, s.DB.QueryRow(q).Scan(&n))
	return n
}
func claim(t *testing.T, s *Store, at time.Time) Claim {
	t.Helper()
	c, err := s.ClaimNext(bg, at, time.Second)
	must(t, err)
	return c
}
func TestDurableQueueVersusOutboxCrash(t *testing.T) {
	if mode := os.Getenv("LAB_CRASH_MODE"); mode != "" {
		s, err := Open(os.Getenv("LAB_DB"))
		if err != nil {
			t.Fatal(err)
		}
		must(t, s.Seed(bg, "x"))
		_, err = s.Update(bg, "x", "closed", "evt", 0, mode == "outbox")
		must(t, err)
		os.Exit(77) // abrupt exit immediately after commit, no deferred cleanup or enqueue
	}
	for _, mode := range []string{"separate", "outbox"} {
		t.Run(mode, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "db.sqlite")
			cmd := exec.Command(os.Args[0], "-test.run=^TestDurableQueueVersusOutboxCrash$")
			cmd.Env = append(os.Environ(), "LAB_CRASH_MODE="+mode, "LAB_DB="+path)
			out, err := cmd.CombinedOutput()
			var ee *exec.ExitError
			if !errors.As(err, &ee) || ee.ExitCode() != 77 {
				t.Fatalf("wrong exit %v %s", err, out)
			}
			s := openTest(t, path)
			defer s.Close()
			status, v, err := s.Snapshot(bg, "x")
			must(t, err)
			if status != "closed" || v != 1 {
				t.Fatalf("snapshot=%s %d", status, v)
			}
			n := count(t, s, "SELECT count(*) FROM outbox")
			want := 0
			if mode == "outbox" {
				want = 1
			}
			if n != want {
				t.Fatalf("outbox=%d want=%d", n, want)
			}
			if n == 1 {
				c := claim(t, s, clock)
				must(t, s.Ack(bg, c, clock))
			}
			t.Logf("child exit=77; business=%s version=%d; recoverable events=%d", status, v, n)
		})
	}
}
func TestStandaloneQueueSurvivesAfterEnqueue(t *testing.T) {
	path := filepath.Join(t.TempDir(), "db.sqlite")
	s := openTest(t, path)
	must(t, s.Seed(bg, "x"))
	e, err := s.Update(bg, "x", "closed", "evt", 0, false)
	must(t, err)
	must(t, s.Enqueue(bg, e))
	must(t, s.Close())
	s = openTest(t, path)
	defer s.Close()
	c := claim(t, s, clock)
	if c.ID != "evt" {
		t.Fatal(c.ID)
	}
	must(t, s.Ack(bg, c, clock))
	t.Log("separate durable enqueue succeeded before reopen: recovered=1 acked=1")
}
func TestOutboxRollback(t *testing.T) {
	s := openTest(t, filepath.Join(t.TempDir(), "db.sqlite"))
	defer s.Close()
	must(t, s.Seed(bg, "x"))
	must(t, s.Seed(bg, "y"))
	_, err := s.Update(bg, "x", "closed", "duplicate", 0, true)
	must(t, err)
	_, err = s.Update(bg, "y", "closed", "duplicate", 0, true)
	if err == nil {
		t.Fatal("expected constraint error")
	}
	st, v, err := s.Snapshot(bg, "y")
	must(t, err)
	if st != "open" || v != 0 || count(t, s, "SELECT count(*) FROM outbox") != 1 {
		t.Fatal("partial commit")
	}
	t.Log("forced duplicate event ID: second business update and its outbox insert rolled back together")
}
func TestDurableBacklog(t *testing.T) {
	path := filepath.Join(t.TempDir(), "db.sqlite")
	s := openTest(t, path)
	// Batch insert to isolate durable capacity from commit-per-event performance.
	tx, err := s.DB.BeginTx(bg, nil)
	must(t, err)
	stmt, err := tx.Prepare("INSERT INTO outbox(id,aggregate_id,version,before_value,after_value) VALUES(?,?,1,'open','closed')")
	must(t, err)
	for i := 0; i < 12000; i++ {
		id := fmt.Sprint(i)
		_, err = stmt.Exec(id, id)
		must(t, err)
	}
	must(t, stmt.Close())
	must(t, tx.Commit())
	must(t, s.Close())
	s = openTest(t, path)
	defer s.Close()
	n := count(t, s, "SELECT count(*) FROM outbox WHERE state='pending'")
	if n != 12000 {
		t.Fatal(n)
	}
	t.Logf("same burst=12000; persisted then reopened=%d; lost=0 (batch; not comparable latency)", n)
}
func TestConcurrentCASAndOrdering(t *testing.T) {
	path := filepath.Join(t.TempDir(), "db.sqlite")
	a := openTest(t, path)
	defer a.Close()
	b := openTest(t, path)
	defer b.Close()
	must(t, a.Seed(bg, "x"))
	var wg sync.WaitGroup
	start := make(chan struct{})
	result := make(chan error, 2)
	for i, s := range []*Store{a, b} {
		wg.Add(1)
		go func(i int, s *Store) {
			defer wg.Done()
			<-start
			_, err := s.Update(bg, "x", fmt.Sprint(i), fmt.Sprintf("evt%d", i), 0, true)
			result <- err
		}(i, s)
	}
	close(start)
	wg.Wait()
	close(result)
	successes, conflicts := 0, 0
	for err := range result {
		if err == nil {
			successes++
		} else if errors.Is(err, ErrConflict) {
			conflicts++
		} else {
			t.Fatal(err)
		}
	}
	if successes != 1 || conflicts != 1 {
		t.Fatalf("success=%d conflict=%d", successes, conflicts)
	}
	st, v, err := a.Snapshot(bg, "x")
	must(t, err)
	if v != 1 {
		t.Fatal(v)
	}
	e, err := a.Update(bg, "x", "closed", "evt-next", 1, true)
	must(t, err)
	if e.Before != st || e.Version != 2 {
		t.Fatalf("bad second event: %+v", e)
	}
	c1 := claim(t, a, clock)
	if c1.Version != 1 {
		t.Fatal(c1)
	}
	_, err = b.ClaimNext(bg, clock, time.Second)
	if !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("second version not blocked: %v", err)
	}
	must(t, a.Ack(bg, c1, clock))
	c2 := claim(t, b, clock)
	if c2.Version != 2 {
		t.Fatal(c2)
	}
	must(t, b.Ack(bg, c2, clock))
	t.Logf("separate SQLite connections concurrently CAS: success=%d conflict=%d; reread/retry gives transition v1→v2; claim order=1,2", successes, conflicts)
}
func TestCrashBetweenEffectAndAck(t *testing.T) {
	if os.Getenv("LAB_EFFECT_CHILD") == "1" {
		s := openTest(t, os.Getenv("LAB_DB"))
		sink := openTest(t, os.Getenv("LAB_SINK"))
		c := claim(t, s, clock)
		must(t, s.LocalAction(bg, c, 0, "set priority", clock))
		must(t, sink.ExternalSink(bg, c.ID+"/action/1"))
		os.Exit(78) // real process termination between external commit and ACK
	}
	path, sinkPath := filepath.Join(t.TempDir(), "db.sqlite"), filepath.Join(t.TempDir(), "sink.sqlite")
	s := openTest(t, path)
	must(t, s.Seed(bg, "x"))
	_, err := s.Update(bg, "x", "closed", "evt", 0, true)
	must(t, err)
	must(t, s.Close())
	cmd := exec.Command(os.Args[0], "-test.run=^TestCrashBetweenEffectAndAck$")
	cmd.Env = append(os.Environ(), "LAB_EFFECT_CHILD=1", "LAB_DB="+path, "LAB_SINK="+sinkPath)
	out, err := cmd.CombinedOutput()
	var ee *exec.ExitError
	if !errors.As(err, &ee) || ee.ExitCode() != 78 {
		t.Fatalf("wrong exit %v %s", err, out)
	}
	s = openTest(t, path)
	defer s.Close()
	sink := openTest(t, sinkPath)
	defer sink.Close()
	_, err = s.ClaimNext(bg, clock, time.Second)
	if !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("early redelivery %v", err)
	}
	now := clock.Add(2 * time.Second)
	c := claim(t, s, now)
	if c.Attempt != 2 {
		t.Fatalf("attempt=%d", c.Attempt)
	}
	stale := c
	stale.Attempt = 1
	if err = s.Ack(bg, stale, now); !errors.Is(err, ErrStaleLease) {
		t.Fatalf("stale ack %v", err)
	}
	if err = s.LocalAction(bg, stale, 2, "stale effect", now); !errors.Is(err, ErrStaleLease) {
		t.Fatalf("stale local %v", err)
	}
	must(t, s.LocalAction(bg, c, 0, "set priority", now))
	must(t, sink.ExternalSink(bg, c.ID+"/action/1"))
	must(t, s.LocalAction(bg, c, 2, "tag", now))
	must(t, s.Ack(bg, c, now))
	local, external := count(t, s, "SELECT count(*) FROM local_effects"), count(t, sink, "SELECT count(*) FROM local_effects")
	if local != 2 || external != 1 {
		t.Fatalf("local=%d sink=%d", local, external)
	}
	t.Logf("child exit=78; delivery attempts=%d stale ACK/local effect rejected; local effects=%d external unique effects=%d", c.Attempt, local, external)
}
func TestRetryAndDeadLetter(t *testing.T) {
	s := openTest(t, filepath.Join(t.TempDir(), "db.sqlite"))
	defer s.Close()
	must(t, s.Seed(bg, "x"))
	_, err := s.Update(bg, "x", "pending", "evt1", 0, true)
	must(t, err)
	_, err = s.Update(bg, "x", "closed", "evt2", 1, true)
	must(t, err)
	c := claim(t, s, clock)
	must(t, s.LocalAction(bg, c, 0, "committed", clock))
	must(t, s.Fail(bg, c, clock, 2*time.Second, 2, "transient"))
	_, err = s.ClaimNext(bg, clock.Add(time.Second), time.Second)
	if !errors.Is(err, sql.ErrNoRows) {
		t.Fatal(err)
	}
	now := clock.Add(2 * time.Second)
	c = claim(t, s, now)
	must(t, s.LocalAction(bg, c, 0, "committed", now))
	must(t, s.Fail(bg, c, now, 0, 2, "permanent"))
	_, err = s.ClaimNext(bg, now, time.Second)
	if !errors.Is(err, sql.ErrNoRows) {
		t.Fatal(err)
	}
	if count(t, s, "SELECT count(*) FROM outbox WHERE state='dead'") != 1 || count(t, s, "SELECT count(*) FROM local_effects") != 1 {
		t.Fatal("wrong terminal status")
	}
	t.Log("attempts=2, dead-letter=1, duplicate local effects=0, successor blocked awaiting disposition")
}
