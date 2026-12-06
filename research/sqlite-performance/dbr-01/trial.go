package dbr01

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math/rand/v2"
	"path/filepath"
	"runtime"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"modernc.org/sqlite"
)

const (
	Schema               = "dbr01-smoke/v1"
	Seed          uint64 = 20261206
	queueCap             = 8
	maxBatch             = 8
	fixedBatch           = 4
	directWorkers        = 4
	requestCount         = 36
	deadlineNS           = int64(20 * time.Millisecond)
	window               = 2 * time.Millisecond
	busyRetries          = 4
	busyDelay            = 250 * time.Microsecond
	SQLiteVersion        = "3.54.1"
	SQLiteSourceID       = "2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76"
)

type Mode string

const (
	Direct   Mode = "direct"
	Fixed    Mode = "fixed"
	Adaptive Mode = "adaptive"
)

type Case struct {
	Mode Mode   `json:"mode"`
	Load string `json:"load"`
}

func Plan() []Case {
	var cases []Case
	for _, m := range []Mode{Direct, Fixed, Adaptive} {
		for _, load := range []string{"paced", "burst"} {
			cases = append(cases, Case{m, load})
		}
	}
	r := rand.New(rand.NewPCG(Seed, 0x4442523031))
	r.Shuffle(len(cases), func(i, j int) { cases[i], cases[j] = cases[j], cases[i] })
	return cases
}
func Offset(load string, i int) int64 {
	if load == "paced" {
		return int64(i) * int64(2*time.Millisecond)
	}
	// Three bursts of 12, each 12 ms apart, independent of completions.
	return int64(i/12) * int64(12*time.Millisecond)
}
func payload(id int) string { return fmt.Sprintf("dbr01:%06d", id) }

type Request struct {
	ID        int    `json:"id"`
	Scheduled int64  `json:"scheduled_ns"`
	Dispatch  int64  `json:"dispatch_ns"`
	Claim     int64  `json:"claim_ns"` // -1 means never claimed
	End       int64  `json:"end_ns"`
	Status    string `json:"status"`
	Batch     int    `json:"batch"` // 0 means no transaction
}
type Tx struct {
	ID      int    `json:"id"`
	Members []int  `json:"members"`
	Start   int64  `json:"start_ns"`
	Commit  int64  `json:"commit_ns"` // -1 means COMMIT was not attempted
	End     int64  `json:"end_ns"`
	Busy    int    `json:"busy"`
	Status  string `json:"status"`
	Error   string `json:"error,omitempty"`
}
type Trial struct {
	Case
	Requests     []Request `json:"requests"`
	Transactions []Tx      `json:"transactions"`
	QueuePeak    int       `json:"queue_peak_observed"`
	Rows         int       `json:"rows"`
	Integrity    string    `json:"integrity"`
	SQLite       string    `json:"sqlite"`
	SourceID     string    `json:"source_id"`
	Go           string    `json:"go"`
	OS           string    `json:"os"`
	Arch         string    `json:"arch"`
	Procs        int       `json:"gomaxprocs"`
}

func target(mode Mode, backlog int) int {
	switch mode {
	case Direct:
		return 1
	case Fixed:
		return fixedBatch
	case Adaptive:
		return min(maxBatch, max(1, 1+backlog))
	default:
		panic("invalid mode")
	}
}
func openDB(ctx context.Context, path string, n int) (*sql.DB, error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(n)
	db.SetMaxIdleConns(n)
	if err = db.PingContext(ctx); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}
func configure(ctx context.Context, c *sql.Conn, init bool) error {
	if init {
		if _, err := c.ExecContext(ctx, "PRAGMA page_size=4096"); err != nil {
			return err
		}
		var mode string
		if err := c.QueryRowContext(ctx, "PRAGMA journal_mode=WAL").Scan(&mode); err != nil {
			return err
		}
		if mode != "wal" {
			return fmt.Errorf("journal mode %q", mode)
		}
	}
	for _, s := range []string{"PRAGMA synchronous=FULL", "PRAGMA busy_timeout=0", "PRAGMA wal_autocheckpoint=1000", "PRAGMA locking_mode=NORMAL", "PRAGMA mmap_size=0", "PRAGMA cache_size=-2048", "PRAGMA temp_store=MEMORY"} {
		if _, err := c.ExecContext(ctx, s); err != nil {
			return err
		}
	}
	for k, want := range map[string]int{"synchronous": 2, "busy_timeout": 0, "wal_autocheckpoint": 1000, "page_size": 4096, "mmap_size": 0, "cache_size": -2048, "temp_store": 2} {
		var got int
		if err := c.QueryRowContext(ctx, "PRAGMA "+k).Scan(&got); err != nil {
			return err
		}
		if got != want {
			return fmt.Errorf("%s: got %d want %d", k, got, want)
		}
	}
	for k, want := range map[string]string{"journal_mode": "wal", "locking_mode": "normal"} {
		var got string
		if err := c.QueryRowContext(ctx, "PRAGMA "+k).Scan(&got); err != nil {
			return err
		}
		if got != want {
			return fmt.Errorf("%s: got %s want %s", k, got, want)
		}
	}
	return nil
}
func isBusy(err error) bool {
	var e *sqlite.Error
	return errors.As(err, &e) && e.Code()&255 == 5
}
func wait(ctx context.Context, d time.Duration) error {
	if d <= 0 {
		return ctx.Err()
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// No client deadline is passed into a claimed transaction. A committed
// request remains committed even if its client deadline expires.
func execute(ctx context.Context, c *sql.Conn, ids []int, clock func() int64, id int) (tx Tx) {
	tx = Tx{ID: id, Members: slices.Clone(ids), Start: clock(), Commit: -1, Status: "failed"}
	defer func() { tx.End = clock() }()
	for {
		_, err := c.ExecContext(ctx, "BEGIN IMMEDIATE")
		if err == nil {
			break
		}
		if !isBusy(err) {
			tx.Error = err.Error()
			return
		}
		tx.Busy++
		if tx.Busy > busyRetries {
			tx.Status = "busy_exhausted"
			return
		}
		if err = wait(ctx, busyDelay); err != nil {
			tx.Error = err.Error()
			return
		}
	}
	// A failure to roll back is a hard diagnostic failure, never a retry.
	active := true
	defer func() {
		if active {
			rctx, cancel := context.WithTimeout(context.Background(), time.Second)
			defer cancel()
			if _, err := c.ExecContext(rctx, "ROLLBACK"); err != nil {
				tx.Status = "failed"
				tx.Error += "; rollback: " + err.Error()
			}
		}
	}()
	for _, rid := range ids {
		if _, err := c.ExecContext(ctx, "INSERT INTO events(id,payload) VALUES (?,?)", rid, payload(rid)); err != nil {
			tx.Error = err.Error()
			return
		}
	}
	tx.Commit = clock()
	if _, err := c.ExecContext(ctx, "COMMIT"); err != nil {
		tx.Error = "commit: " + err.Error()
		return
	}
	active = false
	tx.Status = "committed"
	return
}

// Admission is nonblocking; no hidden producer backlog or goroutine per request.
func admit(q chan<- int, r *Request, now int64) bool {
	r.Dispatch = now
	if now >= r.Scheduled+deadlineNS {
		r.Status = "cancel_before_admit"
		r.End = now
		return false
	}
	select {
	case q <- r.ID:
		return true
	default:
		r.Status = "rejected_full"
		r.End = now
		return false
	}
}

// Only the owning consumer can claim a request.
func claim(r *Request, now int64) bool {
	if now >= r.Scheduled+deadlineNS {
		r.Status = "cancel_queued"
		r.End = now
		return false
	}
	r.Claim = now
	return true
}
func collect(q <-chan int, first, n int, delay time.Duration) []int {
	ids := []int{first}
	if n == 1 {
		return ids
	}
	t := time.NewTimer(delay)
	defer t.Stop()
	for len(ids) < n {
		// Prefer bounded elapsed time even if the queue stays readable.
		select {
		case <-t.C:
			return ids
		default:
		}
		select {
		case id, ok := <-q:
			if !ok {
				return ids
			}
			ids = append(ids, id)
		case <-t.C:
			return ids
		}
	}
	return ids
}
func checkRows(ctx context.Context, db *sql.DB, expected map[int]string) (int, string, error) {
	rows, err := db.QueryContext(ctx, "SELECT id,payload FROM events ORDER BY id")
	if err != nil {
		return 0, "", err
	}
	n := 0
	for rows.Next() {
		var id int
		var value string
		if err = rows.Scan(&id, &value); err != nil {
			rows.Close()
			return n, "", err
		}
		if want, ok := expected[id]; !ok || want != value {
			rows.Close()
			return n, "", fmt.Errorf("unexpected row %d %q", id, value)
		}
		n++
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return n, "", err
	}
	if n != len(expected) {
		return n, "", fmt.Errorf("row count %d != %d", n, len(expected))
	}
	var integrity string
	if err = db.QueryRowContext(ctx, "PRAGMA integrity_check").Scan(&integrity); err != nil {
		return n, "", err
	}
	if integrity != "ok" {
		return n, integrity, fmt.Errorf("integrity: %s", integrity)
	}
	return n, integrity, nil
}

// Run is a fixed, small developer smoke trial, not a performance benchmark.
func Run(ctx context.Context, dir string, c Case) (out Trial, err error) {
	out = Trial{Case: c, Go: runtime.Version(), OS: runtime.GOOS, Arch: runtime.GOARCH, Procs: runtime.GOMAXPROCS(0)}
	if c.Mode != Direct && c.Mode != Fixed && c.Mode != Adaptive {
		return out, fmt.Errorf("invalid mode")
	}
	if c.Load != "paced" && c.Load != "burst" {
		return out, fmt.Errorf("invalid load")
	}
	if out.Go != "go1.27.4" || out.Procs != 1 || out.OS != "linux" {
		return out, fmt.Errorf("toolchain or CPU mismatch")
	}
	path := filepath.Join(dir, "events.db")
	workers := 1
	if c.Mode == Direct {
		workers = directWorkers
	}
	db, err := openDB(ctx, path, workers)
	if err != nil {
		return out, err
	}
	defer db.Close()
	conns := make([]*sql.Conn, 0, workers)
	defer func() {
		for _, conn := range conns {
			conn.Close()
		}
	}()
	for i := 0; i < workers; i++ {
		conn, e := db.Conn(ctx)
		if e != nil {
			return out, e
		}
		conns = append(conns, conn)
		if e = configure(ctx, conn, i == 0); e != nil {
			return out, e
		}
	}
	first := conns[0]
	if err = first.QueryRowContext(ctx, "SELECT sqlite_version(),sqlite_source_id()").Scan(&out.SQLite, &out.SourceID); err != nil {
		return
	}
	if out.SQLite != SQLiteVersion || out.SourceID != SQLiteSourceID {
		return out, fmt.Errorf("SQLite identity mismatch: version=%q source_id=%q", out.SQLite, out.SourceID)
	}
	if _, err = first.ExecContext(ctx, "CREATE TABLE events(id INTEGER PRIMARY KEY,payload TEXT NOT NULL)"); err != nil {
		return
	}
	// Reset the initial schema WAL; every case starts from an empty database.
	var busy, log, done int
	if err = first.QueryRowContext(ctx, "PRAGMA wal_checkpoint(TRUNCATE)").Scan(&busy, &log, &done); err != nil {
		return
	}
	if busy != 0 || log != 0 || done != 0 {
		return out, fmt.Errorf("initial checkpoint incomplete")
	}
	out.Requests = make([]Request, requestCount)
	for i := range out.Requests {
		out.Requests[i] = Request{ID: i + 1, Scheduled: Offset(c.Load, i), Claim: -1}
	}
	q := make(chan int, queueCap)
	var wg sync.WaitGroup
	var seq atomic.Int32
	var mu sync.Mutex
	// Use a monotonic clock with an absolute open-loop schedule.
	start := time.Now().Add(10 * time.Millisecond)
	clock := func() int64 { return time.Since(start).Nanoseconds() }
	for _, conn := range conns {
		wg.Add(1)
		go func(conn *sql.Conn) {
			defer wg.Done()
			for id := range q {
				group := collect(q, id, target(c.Mode, len(q)), window)
				now := clock()
				ids := group[:0]
				for _, rid := range group {
					if claim(&out.Requests[rid-1], now) {
						ids = append(ids, rid)
					}
				}
				if len(ids) == 0 {
					continue
				}
				bid := int(seq.Add(1))
				tx := execute(ctx, conn, ids, clock, bid)
				for _, rid := range ids {
					r := &out.Requests[rid-1]
					r.Batch = bid
					r.End = tx.End
					r.Status = tx.Status
					if r.Status == "committed" && r.End >= r.Scheduled+deadlineNS {
						r.Status = "committed_late"
					}
				}
				mu.Lock()
				out.Transactions = append(out.Transactions, tx)
				mu.Unlock()
			}
		}(conn)
	}
	for i := range out.Requests {
		r := &out.Requests[i]
		if e := wait(ctx, time.Until(start.Add(time.Duration(r.Scheduled)))); e != nil {
			close(q)
			wg.Wait()
			return out, e
		}
		admit(q, r, clock())
		out.QueuePeak = max(out.QueuePeak, len(q))
	}
	close(q)
	wg.Wait()
	slices.SortFunc(out.Transactions, func(a, b Tx) int { return a.ID - b.ID })
	expected := map[int]string{}
	for _, r := range out.Requests {
		switch r.Status {
		case "committed", "committed_late":
			expected[r.ID] = payload(r.ID)
		case "rejected_full", "cancel_before_admit", "cancel_queued", "busy_exhausted":
		default:
			return out, fmt.Errorf("request %d failed: %+v", r.ID, r)
		}
	}
	// Close all connections and reopen to verify the actual persisted rows.
	for _, conn := range conns {
		if err = conn.Close(); err != nil {
			return
		}
	}
	conns = nil
	if err = db.Close(); err != nil {
		return
	}
	reopened, e := openDB(ctx, path, 1)
	if e != nil {
		return out, e
	}
	defer reopened.Close()
	out.Rows, out.Integrity, err = checkRows(ctx, reopened, expected)
	return
}
