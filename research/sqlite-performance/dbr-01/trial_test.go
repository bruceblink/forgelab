package dbr01

import (
	"context"
	"encoding/json"
	"fmt"
	"path/filepath"
	"reflect"
	"runtime"
	"testing"
	"time"
)

func TestDBR01Admission(t *testing.T) {
	q := make(chan int, queueCap)
	for i := 1; i <= queueCap; i++ {
		r := Request{ID: i, Claim: -1}
		if !admit(q, &r, 1) {
			t.Fatalf("admission %d: %+v", i, r)
		}
	}
	r := Request{ID: queueCap + 1, Claim: -1}
	if admit(q, &r, 2) || r.Status != "rejected_full" || r.End != 2 || r.Claim != -1 {
		t.Fatalf("reject: %+v", r)
	}
	r = Request{ID: 99, Claim: -1}
	if admit(q, &r, deadlineNS) || r.Status != "cancel_before_admit" {
		t.Fatalf("expired admission: %+v", r)
	}
	r = Request{ID: 1, Claim: -1}
	if claim(&r, deadlineNS) || r.Status != "cancel_queued" || r.Claim != -1 {
		t.Fatalf("expired claim: %+v", r)
	}
	r = Request{ID: 2, Claim: -1}
	if !claim(&r, deadlineNS-1) || r.Claim != deadlineNS-1 {
		t.Fatalf("valid claim: %+v", r)
	}
	if len(q) != queueCap {
		t.Fatal("bounded admission violated")
	}
	close(q)
}
func TestDBR01Policy(t *testing.T) {
	for backlog := 0; backlog <= queueCap; backlog++ {
		if target(Direct, backlog) != 1 || target(Fixed, backlog) != fixedBatch || target(Adaptive, backlog) != min(maxBatch, 1+backlog) {
			t.Fatalf("target backlog %d", backlog)
		}
	}
	q := make(chan int, 4)
	q <- 2
	q <- 3
	close(q)
	if got := collect(q, 1, 4, window); !reflect.DeepEqual(got, []int{1, 2, 3}) {
		t.Fatalf("closed queue: %v", got)
	}
	q = make(chan int)
	if got := collect(q, 1, 4, window); !reflect.DeepEqual(got, []int{1}) {
		t.Fatalf("bounded wait: %v", got)
	}
	if !reflect.DeepEqual(Plan(), Plan()) {
		t.Fatal("plan not reproducible")
	}
	seen := map[Case]bool{}
	for _, c := range Plan() {
		if seen[c] {
			t.Fatal("duplicate case")
		}
		seen[c] = true
	}
	if len(seen) != 6 {
		t.Fatal("wrong plan size")
	}
}
func TestDBR01Atomicity(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	db, err := openDB(ctx, filepath.Join(t.TempDir(), "atomic.db"), 2)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	a, err := db.Conn(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	if err = configure(ctx, a, true); err != nil {
		t.Fatal(err)
	}
	b, err := db.Conn(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	if err = configure(ctx, b, false); err != nil {
		t.Fatal(err)
	}
	if _, err = a.ExecContext(ctx, "CREATE TABLE events(id INTEGER PRIMARY KEY,payload TEXT NOT NULL)"); err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	clock := func() int64 { return time.Since(start).Nanoseconds() }
	tx := execute(ctx, a, []int{1, 1}, clock, 1)
	if tx.Status != "failed" || tx.Commit != -1 || tx.Error == "" {
		t.Fatalf("duplicate not rolled back: %+v", tx)
	}
	var n int
	if err = a.QueryRowContext(ctx, "SELECT count(*) FROM events").Scan(&n); err != nil || n != 0 {
		t.Fatalf("partial rollback: %d %v", n, err)
	}
	if _, err = a.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		t.Fatal(err)
	}
	tx = execute(ctx, b, []int{2}, clock, 2)
	if tx.Status != "busy_exhausted" || tx.Busy != busyRetries+1 || tx.Commit != -1 {
		t.Fatalf("busy bound: %+v", tx)
	}
	if _, err = a.ExecContext(ctx, "ROLLBACK"); err != nil {
		t.Fatal(err)
	}
	tx = execute(ctx, b, []int{2, 3}, clock, 3)
	if tx.Status != "committed" || tx.Commit < 0 || tx.End < tx.Commit {
		t.Fatalf("commit: %+v", tx)
	}
	a.Close()
	b.Close()
	n, _, err = checkRows(ctx, db, map[int]string{2: payload(2), 3: payload(3)})
	if n != 2 || err != nil {
		t.Fatalf("atomic commit: %d %v", n, err)
	}
}
func validateTrial(t *testing.T, tr Trial) {
	t.Helper()
	if len(tr.Requests) != requestCount || tr.QueuePeak < 0 || tr.QueuePeak > queueCap || tr.Integrity != "ok" {
		t.Fatalf("invalid trial envelope")
	}
	members := map[int]int{}
	committed := 0
	for i, tx := range tr.Transactions {
		if tx.ID != i+1 || len(tx.Members) < 1 || len(tx.Members) > maxBatch || tx.Start < 0 || tx.End < tx.Start || tx.Busy < 0 || tx.Busy > busyRetries+1 {
			t.Fatalf("invalid tx %+v", tx)
		}
		if tr.Mode == Direct && len(tx.Members) != 1 || tr.Mode == Fixed && len(tx.Members) > fixedBatch {
			t.Fatalf("invalid batch size %+v", tx)
		}
		if tx.Status == "committed" {
			if tx.Commit < tx.Start || tx.End < tx.Commit || tx.Busy > busyRetries || tx.Error != "" {
				t.Fatalf("invalid committed tx %+v", tx)
			}
		} else if tx.Status != "busy_exhausted" || tx.Busy != busyRetries+1 || tx.Commit != -1 || tx.Error != "" {
			t.Fatalf("invalid failure %+v", tx)
		}
		for _, id := range tx.Members {
			if id < 1 || id > len(tr.Requests) || members[id] != 0 {
				t.Fatalf("duplicate or invalid tx member %d", id)
			}
			members[id] = tx.ID
		}
	}
	for i, r := range tr.Requests {
		if r.ID != i+1 || r.Scheduled != Offset(tr.Load, i) || r.Dispatch < r.Scheduled || r.End < r.Dispatch {
			t.Fatalf("invalid request %+v", r)
		}
		due := r.Scheduled + deadlineNS
		if r.Batch == 0 {
			if members[r.ID] != 0 || r.Claim != -1 {
				t.Fatalf("unclaimed linked %+v", r)
			}
			switch r.Status {
			case "rejected_full":
				if r.Dispatch >= due || r.End != r.Dispatch {
					t.Fatalf("rejection %+v", r)
				}
			case "cancel_before_admit":
				if r.Dispatch < due || r.End != r.Dispatch {
					t.Fatalf("early cancellation %+v", r)
				}
			case "cancel_queued":
				if r.Dispatch >= due || r.End < due {
					t.Fatalf("queue cancellation %+v", r)
				}
			default:
				t.Fatalf("bad unclaimed status %+v", r)
			}
		} else {
			if r.Batch != members[r.ID] || r.Batch > len(tr.Transactions) || r.Claim < r.Dispatch || r.Claim >= due {
				t.Fatalf("invalid claim %+v", r)
			}
			tx := tr.Transactions[r.Batch-1]
			if r.Claim > tx.Start || r.End != tx.End {
				t.Fatalf("tx mismatch %+v", r)
			}
			want := tx.Status
			if want == "committed" {
				committed++
				if r.End >= due {
					want = "committed_late"
				}
			}
			if r.Status != want {
				t.Fatalf("outcome mismatch %+v", r)
			}
		}
	}
	if committed != tr.Rows {
		t.Fatalf("committed=%d rows=%d", committed, tr.Rows)
	}
}
func TestDBR01Smoke(t *testing.T) {
	old := runtime.GOMAXPROCS(1)
	defer runtime.GOMAXPROCS(old)
	plan := Plan()
	p, err := json.Marshal(struct {
		Schema string `json:"schema"`
		Seed   uint64 `json:"seed"`
		Cases  []Case `json:"cases"`
	}{Schema, Seed, plan})
	if err != nil {
		t.Fatal(err)
	}
	fmt.Printf("DBR01_PLAN %s\n", p)
	for _, c := range plan {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		tr, err := Run(ctx, t.TempDir(), c)
		cancel()
		if err != nil {
			t.Fatalf("%+v: %v", c, err)
		}
		validateTrial(t, tr)
		b, err := json.Marshal(tr)
		if err != nil {
			t.Fatal(err)
		}
		fmt.Printf("DBR01_TRIAL %s\n", b)
	}
}
