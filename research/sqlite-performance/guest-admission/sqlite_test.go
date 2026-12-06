//go:build linux

package admission

import (
	"context"
	"database/sql"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"runtime/debug"
	"strings"
	"testing"
	"time"
)

// A single pinned physical connection per handle; no pooling-induced false
// success. PRAGMA settings are applied and read back for each connection.
type connection struct {
	db     *sql.DB
	c      *sql.Conn
	ctx    context.Context
	closed bool
}

func openDB(t *testing.T, path string) *connection {
	t.Helper()
	ctx := sqlContext(t)
	dsn := (&url.URL{Scheme: "file", Path: path}).String()
	db, err := sql.Open("sqlite", dsn)
	must(t, "sql.Open", err)
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	x := &connection{db: db, ctx: ctx}
	t.Cleanup(func() { x.close(t) })
	x.c, err = db.Conn(ctx)
	must(t, "physical connection", err)
	x.exec(t, "PRAGMA busy_timeout=0")
	x.exec(t, "PRAGMA synchronous=FULL")
	x.exec(t, "PRAGMA wal_autocheckpoint=0")
	x.exec(t, "PRAGMA locking_mode=NORMAL")
	x.exec(t, "PRAGMA mmap_size=0")
	x.exec(t, "PRAGMA temp_store=MEMORY")
	check(t, x.integer(t, "PRAGMA busy_timeout") == 0, "busy_timeout mismatch")
	check(t, x.integer(t, "PRAGMA synchronous") == 2, "synchronous FULL not active")
	check(t, x.integer(t, "PRAGMA wal_autocheckpoint") == 0, "auto-checkpoint not disabled")
	check(t, strings.EqualFold(x.str(t, "PRAGMA locking_mode"), "normal"), "exclusive locking mode is not allowed")
	evidence(t, "connection_config", map[string]any{"synchronous": "FULL", "wal_autocheckpoint": 0, "busy_timeout_ms": 0, "locking_mode": "normal"})
	return x
}
func (x *connection) close(t *testing.T) {
	t.Helper()
	if x.closed {
		return
	}
	x.closed = true
	if x.c != nil {
		if err := x.c.Close(); err != nil {
			t.Errorf("close conn: %v", err)
		}
	}
	if err := x.db.Close(); err != nil {
		t.Errorf("close DB: %v", err)
	}
}
func (x *connection) exec(t *testing.T, q string, args ...any) {
	t.Helper()
	_, err := x.c.ExecContext(x.ctx, q, args...)
	must(t, q, err)
}
func (x *connection) integer(t *testing.T, q string) int {
	t.Helper()
	var v int
	must(t, q, x.c.QueryRowContext(x.ctx, q).Scan(&v))
	return v
}
func (x *connection) str(t *testing.T, q string) string {
	t.Helper()
	var v string
	must(t, q, x.c.QueryRowContext(x.ctx, q).Scan(&v))
	return v
}
func (x *connection) assertWAL(t *testing.T) {
	t.Helper()
	check(t, strings.EqualFold(x.str(t, "PRAGMA journal_mode"), "wal"), "WAL mode not active")
}
func (x *connection) begin(t *testing.T, kind string) {
	t.Helper()
	x.exec(t, kind)
	// On a fatal assertion, close the physical connection after rolling back.
	t.Cleanup(func() {
		if !x.closed {
			ctx, cancel := context.WithTimeout(context.Background(), time.Second)
			defer cancel()
			_, _ = x.c.ExecContext(ctx, "ROLLBACK")
		}
	})
}
func newDB(t *testing.T, path string) *connection {
	t.Helper()
	x := openDB(t, path)
	x.exec(t, "PRAGMA page_size=4096")
	check(t, strings.EqualFold(x.str(t, "PRAGMA journal_mode=WAL"), "wal"), "cannot enable WAL")
	check(t, x.integer(t, "PRAGMA page_size") == 4096, "page_size mismatch")
	check(t, x.integer(t, "PRAGMA synchronous") == 2, "FULL not active after switching WAL")
	x.exec(t, "CREATE TABLE records(id INTEGER PRIMARY KEY, v INTEGER NOT NULL, payload TEXT NOT NULL DEFAULT '')")
	x.exec(t, "INSERT INTO records(id,v) VALUES(1,0)")
	x.truncate(t, path)
	return x
}
func dbPath(t *testing.T) string { t.Helper(); return filepath.Join(t.TempDir(), "probe.db") }

type checkpoint struct {
	Busy int `json:"busy"`
	Log  int `json:"log_frames"`
	Done int `json:"checkpointed_frames"`
}

func (x *connection) checkpoint(t *testing.T, mode string) checkpoint {
	t.Helper()
	var v checkpoint
	must(t, "checkpoint "+mode, x.c.QueryRowContext(x.ctx, "PRAGMA wal_checkpoint("+mode+")").Scan(&v.Busy, &v.Log, &v.Done))
	evidence(t, "checkpoint", map[string]any{"mode": mode, "result": v, "remaining_frames": v.Log - v.Done})
	check(t, (v.Busy == 0 || v.Busy == 1) && v.Log >= 0 && v.Done >= 0 && v.Done <= v.Log, "invalid checkpoint result: %+v", v)
	return v
}
func (x *connection) truncate(t *testing.T, path string) {
	t.Helper()
	v := x.checkpoint(t, "TRUNCATE")
	check(t, v == (checkpoint{}), "TRUNCATE incomplete: %+v", v)
	check(t, pathSize(t, path+"-wal") == 0, "WAL not truncated")
}
func sqliteCode(err error) int {
	var v interface{ Code() int }
	if errors.As(err, &v) {
		return v.Code()
	}
	return -1
}
func requireBusy(t *testing.T, err error) {
	t.Helper()
	code := sqliteCode(err)
	evidence(t, "writer_conflict", map[string]any{"code": code, "error": fmt.Sprint(err)})
	check(t, err != nil && code >= 0 && code&255 == 5, "expected SQLITE_BUSY (primary code 5), got %v/code=%d", err, code)
}
func checkSidecars(t *testing.T, path string) {
	t.Helper()
	w := pathSize(t, path+"-wal")
	s := pathSize(t, path+"-shm")
	check(t, w > 32 && s > 0, "WAL/SHM missing or empty: %d/%d", w, s)
	evidence(t, "sidecars", map[string]any{"wal_bytes": w, "shm_bytes": s})
}

type row struct {
	ID      int
	V       int
	Payload string
}

func assertRows(t *testing.T, x *connection, want []row) {
	t.Helper()
	rs, err := x.c.QueryContext(x.ctx, "SELECT id,v,payload FROM records ORDER BY id")
	must(t, "read exact rows", err)
	defer rs.Close()
	got := make([]row, 0, len(want))
	for rs.Next() {
		var r row
		must(t, "scan row", rs.Scan(&r.ID, &r.V, &r.Payload))
		got = append(got, r)
		check(t, len(got) <= len(want), "unexpected extra row")
	}
	must(t, "rows.Err", rs.Err())
	must(t, "close rows", rs.Close())
	check(t, reflect.DeepEqual(got, want), "row mismatch: got=%+v want=%+v", got, want)
	rs, err = x.c.QueryContext(x.ctx, "PRAGMA integrity_check")
	must(t, "integrity_check", err)
	defer rs.Close()
	var results []string
	for rs.Next() {
		var v string
		must(t, "scan integrity_check", rs.Scan(&v))
		results = append(results, v)
		check(t, len(results) <= 2, "integrity_check reported multiple errors")
	}
	must(t, "integrity rows.Err", rs.Err())
	check(t, reflect.DeepEqual(results, []string{"ok"}), "integrity_check=%v", results)
	evidence(t, "exact_rows_and_integrity", map[string]any{"rows": len(got), "integrity": "ok"})
}

func TestSQLiteIdentity(t *testing.T) {
	check(t, runtime.Version() == GoVersion, "toolchain mismatch: got %s want %s", runtime.Version(), GoVersion)
	check(t, runtime.GOMAXPROCS(0) == 1, "GOMAXPROCS must be 1")
	check(t, os.Getenv("MODERNC_SQLITE_OFD_LOCK") == "", "non-default OFD locking override prohibited")
	x := newDB(t, dbPath(t))
	version := x.str(t, "SELECT sqlite_version()")
	sourceID := x.str(t, "SELECT sqlite_source_id()")
	check(t, version == SQLiteVersion, "SQLite version %s, expected %s", version, SQLiteVersion)
	check(t, len(sourceID) > 20, "missing SQLite source ID")
	var opts []string
	rs, err := x.c.QueryContext(x.ctx, "PRAGMA compile_options")
	must(t, "compile options", err)
	defer rs.Close()
	for rs.Next() {
		var s string
		must(t, "scan option", rs.Scan(&s))
		opts = append(opts, s)
		check(t, len(opts) <= 256, "compile options budget exceeded")
	}
	must(t, "compile options rows.Err", rs.Err())
	must(t, "close compile options", rs.Close())
	check(t, len(opts) > 0, "missing compile options")
	observedModules := map[string]string{}
	buildAvailable := false
	settings := map[string]string{}
	if bi, ok := debug.ReadBuildInfo(); ok {
		buildAvailable = true
		for _, dep := range bi.Deps {
			if dep.Path == DriverModule || dep.Path == "modernc.org/libc" {
				check(t, dep.Replace == nil, "dependency replacement prohibited: %s", dep.Path)
				observedModules[dep.Path] = dep.Version
			}
		}
		for _, s := range bi.Settings {
			switch s.Key {
			case "GOOS", "GOARCH", "GOARM64", "CGO_ENABLED":
				settings[s.Key] = s.Value
			}
		}
	}
	for name, want := range map[string]string{DriverModule: DriverVersion, "modernc.org/libc": LibcVersion} {
		if got, ok := observedModules[name]; ok {
			check(t, got == want, "dependency version mismatch: %s=%s", name, got)
		}
	}
	if v, ok := settings["CGO_ENABLED"]; ok {
		check(t, v == "0", "CGO_ENABLED=%s", v)
	}
	evidence(t, "identity", map[string]any{"go": runtime.Version(), "os": runtime.GOOS, "arch": runtime.GOARCH, "gomaxprocs": runtime.GOMAXPROCS(0), "sqlite": version, "source_id": sourceID, "compile_options": opts, "build_info_available": buildAvailable, "observed_modules": observedModules, "build_settings": settings, "identity_source": "process observations; external manifest/runner evidence required"})
}

func TestSQLiteWriterLock(t *testing.T) {
	path := dbPath(t)
	a := newDB(t, path)
	b := openDB(t, path)
	b.assertWAL(t)
	a.begin(t, "BEGIN IMMEDIATE")
	a.exec(t, "UPDATE records SET v=10 WHERE id=1")
	check(t, b.integer(t, "SELECT v FROM records WHERE id=1") == 0, "dirty read")
	_, err := b.c.ExecContext(b.ctx, "BEGIN IMMEDIATE")
	requireBusy(t, err)
	a.exec(t, "COMMIT")
	check(t, b.integer(t, "SELECT v FROM records WHERE id=1") == 10, "committed value not visible")
	b.begin(t, "BEGIN IMMEDIATE")
	b.exec(t, "UPDATE records SET v=20 WHERE id=1")
	b.exec(t, "COMMIT")
	assertRows(t, a, []row{{1, 20, ""}})
}

func TestSQLiteCrossProcessWAL(t *testing.T) {
	mode, path := childPath(t, "probe.db", "sqlite_locked", "sqlite_released")
	if mode != "" {
		x := openDB(t, path)
		x.assertWAL(t)
		if mode == "sqlite_locked" {
			check(t, x.integer(t, "SELECT v FROM records WHERE id=1") == 0, "cross-process dirty read")
			_, err := x.c.ExecContext(x.ctx, "BEGIN IMMEDIATE")
			requireBusy(t, err)
		} else {
			check(t, x.integer(t, "SELECT v FROM records WHERE id=1") == 10, "cross-process commit not visible")
			x.begin(t, "BEGIN IMMEDIATE")
			x.exec(t, "UPDATE records SET v=20 WHERE id=1")
			x.exec(t, "COMMIT")
		}
		fmt.Println(marker(mode))
		return
	}
	path = dbPath(t)
	x := newDB(t, path)
	x.begin(t, "BEGIN IMMEDIATE")
	x.exec(t, "UPDATE records SET v=10 WHERE id=1")
	requireMarker(t, child(t, "sqlite_locked", path, 0), "sqlite_locked")
	x.exec(t, "COMMIT")
	checkSidecars(t, path)
	requireMarker(t, child(t, "sqlite_released", path, 0), "sqlite_released")
	assertRows(t, x, []row{{1, 20, ""}})
}

func TestSQLiteCheckpoint(t *testing.T) {
	path := dbPath(t)
	w := newDB(t, path)
	r := openDB(t, path)
	r.assertWAL(t)
	r.begin(t, "BEGIN")
	check(t, r.integer(t, "SELECT v FROM records WHERE id=1") == 0, "initial snapshot mismatch")
	for i := 1; i <= 4; i++ {
		w.begin(t, "BEGIN IMMEDIATE")
		w.exec(t, "UPDATE records SET v=? WHERE id=1", i)
		w.exec(t, "COMMIT")
	}
	checkSidecars(t, path)
	observer := openDB(t, path)
	observer.assertWAL(t)
	check(t, observer.integer(t, "SELECT v FROM records WHERE id=1") == 4, "new reader missing committed value")
	check(t, r.integer(t, "SELECT v FROM records WHERE id=1") == 0, "read snapshot changed")
	p := w.checkpoint(t, "PASSIVE")
	check(t, p.Busy == 0 && p.Log > p.Done, "PASSIVE must leave frames with old snapshot: %+v", p)
	q := w.checkpoint(t, "TRUNCATE")
	check(t, q.Busy == 1 && q.Log > q.Done, "TRUNCATE must be blocked by old snapshot: %+v", q)
	check(t, pathSize(t, path+"-wal") > 32, "blocked TRUNCATE lost WAL")
	check(t, r.integer(t, "SELECT v FROM records WHERE id=1") == 0, "snapshot changed during checkpoint")
	r.exec(t, "COMMIT")
	r.close(t)
	observer.close(t)
	w.truncate(t, path)
	assertRows(t, w, []row{{1, 4, ""}})
}

func TestSQLiteRollbackReopen(t *testing.T) {
	path := dbPath(t)
	x := newDB(t, path)
	x.begin(t, "BEGIN IMMEDIATE")
	x.exec(t, "INSERT INTO records(id,v) VALUES(2,20),(3,30)")
	x.exec(t, "COMMIT")
	x.begin(t, "BEGIN IMMEDIATE")
	x.exec(t, "UPDATE records SET v=99 WHERE id=1")
	x.exec(t, "INSERT INTO records(id,v) VALUES(4,40)")
	_, err := x.c.ExecContext(x.ctx, "INSERT INTO records(id,v) VALUES(2,999)")
	code := sqliteCode(err)
	check(t, err != nil && code >= 0 && code&255 == 19, "expected SQLITE_CONSTRAINT, got %v/code=%d", err, code)
	x.exec(t, "ROLLBACK")
	x.close(t)
	y := openDB(t, path)
	y.assertWAL(t)
	assertRows(t, y, []row{{1, 0, ""}, {2, 20, ""}, {3, 30, ""}})
}

func TestSQLiteAbruptExitRecovery(t *testing.T) {
	mode, path := childPath(t, "probe.db", "abrupt")
	if mode != "" {
		x := openDB(t, path)
		x.assertWAL(t)
		x.begin(t, "BEGIN IMMEDIATE")
		x.exec(t, "INSERT INTO records(id,v) VALUES(2,20),(3,30)")
		x.exec(t, "COMMIT")
		before := pathSize(t, path+"-wal")
		x.exec(t, "PRAGMA cache_size=8")
		x.exec(t, "PRAGMA cache_spill=ON")
		check(t, x.integer(t, "PRAGMA cache_size") == 8, "cache_size mismatch")
		check(t, x.integer(t, "PRAGMA cache_spill") > 0, "cache spill disabled")
		x.begin(t, "BEGIN IMMEDIATE")
		x.exec(t, "UPDATE records SET v=99 WHERE id=1")
		for i := 4; i < 68; i++ {
			x.exec(t, "INSERT INTO records(id,v,payload) VALUES(?,?,?)", i, i, strings.Repeat("u", 4096))
		}
		after := pathSize(t, path+"-wal")
		check(t, after > before, "uncommitted WAL spill not observed")
		fmt.Printf("uncommitted_wal_bytes_before=%d after=%d\n", before, after)
		// No commit, rollback, Close or deferred cleanup. This is process exit,
		// not a VM reset or physical power-loss simulation.
		fmt.Println(marker(mode))
		os.Exit(crashExit)
	}
	path = dbPath(t)
	x := newDB(t, path)
	x.close(t)
	r := child(t, "abrupt", path, crashExit)
	requireMarker(t, r, "abrupt")
	checkSidecars(t, path)
	inspectWALTail(t, path+"-wal")
	// Reopen only after observing retained sidecars from the terminated process.
	y := openDB(t, path)
	y.assertWAL(t)
	want := []row{{1, 0, ""}, {2, 20, ""}, {3, 30, ""}}
	assertRows(t, y, want)
	y.truncate(t, path)
	y.close(t)
	z := openDB(t, path)
	z.assertWAL(t)
	assertRows(t, z, want)
	evidence(t, "recovery_scope", map[string]any{"abrupt_process_exit": true, "committed_rows_preserved": true, "uncommitted_rows_absent": true, "checkpoint_and_second_reopen": true, "vm_restart": "not_verified", "power_loss": "not_verified"})
}

// inspectWALTail checks structural evidence before recovery opens the database.
// It does not validate SQLite checksums or simulate corrupted/torn writes.
func inspectWALTail(t *testing.T, path string) {
	t.Helper()
	const max = 2 * 1024 * 1024
	f, err := os.Open(path)
	must(t, "open retained WAL", err)
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, max+1))
	must(t, "read retained WAL", err)
	check(t, len(b) >= 32 && len(b) <= max, "invalid WAL size: %d", len(b))
	magic := binary.BigEndian.Uint32(b[:4])
	check(t, magic == 0x377f0682 || magic == 0x377f0683, "invalid WAL magic: %x", magic)
	check(t, binary.BigEndian.Uint32(b[4:8]) == 3007000, "unexpected WAL format")
	pageSize := int(binary.BigEndian.Uint32(b[8:12]))
	check(t, pageSize == 4096, "unexpected WAL page size: %d", pageSize)
	stride := pageSize + 24
	check(t, (len(b)-32)%stride == 0, "incomplete WAL frame")
	frames := (len(b) - 32) / stride
	lastCommit := 0
	for i := 0; i < frames; i++ {
		off := 32 + i*stride
		check(t, binary.BigEndian.Uint32(b[off:off+4]) != 0, "invalid page number in frame %d", i+1)
		if binary.BigEndian.Uint32(b[off+4:off+8]) != 0 {
			lastCommit = i + 1
		}
	}
	check(t, lastCommit > 0 && lastCommit < frames, "expected committed frames and uncommitted tail: frames=%d last_commit=%d", frames, lastCommit)
	evidence(t, "wal_tail_structure", map[string]any{"frames": frames, "last_commit_frame": lastCommit, "uncommitted_tail_frames": frames - lastCommit, "page_size": pageSize, "checksums": "not_validated"})
}
