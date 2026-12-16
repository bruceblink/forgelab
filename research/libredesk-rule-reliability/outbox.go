package lab

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"path/filepath"
	"time"

	_ "github.com/mattn/go-sqlite3"
)

var ErrConflict = errors.New("version conflict")
var ErrStaleLease = errors.New("stale lease")

const schema = `
CREATE TABLE IF NOT EXISTS business (
 id TEXT PRIMARY KEY, status TEXT NOT NULL, version INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS outbox (
 id TEXT PRIMARY KEY, aggregate_id TEXT NOT NULL, version INTEGER NOT NULL,
 before_value TEXT NOT NULL, after_value TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','leased','done','dead')),
 attempts INTEGER NOT NULL DEFAULT 0, lease_until INTEGER NOT NULL DEFAULT 0,
 available_at INTEGER NOT NULL DEFAULT 0, last_error TEXT NOT NULL DEFAULT '',
 UNIQUE(aggregate_id,version)
);
CREATE INDEX IF NOT EXISTS outbox_ready ON outbox(state,available_at,lease_until,aggregate_id,version);
CREATE TABLE IF NOT EXISTS local_effects (
 action_id TEXT PRIMARY KEY, value TEXT NOT NULL
);
`

type Store struct{ DB *sql.DB }

func Open(path string) (*Store, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	u := url.URL{Scheme: "file", Path: abs, RawQuery: "_busy_timeout=5000&_journal_mode=WAL&_synchronous=FULL&_txlock=immediate"}
	db, err := sql.Open("sqlite3", u.String())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1) // simple lab; separate Store handles still contend via SQLite locks
	if _, err = db.Exec(schema); err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db}, nil
}
func (s *Store) Close() error { return s.DB.Close() }
func (s *Store) Seed(ctx context.Context, id string) error {
	_, err := s.DB.ExecContext(ctx, "INSERT INTO business(id,status,version) VALUES (?,'open',0)", id)
	return err
}
func (s *Store) Snapshot(ctx context.Context, id string) (string, int, error) {
	var status string
	var version int
	err := s.DB.QueryRowContext(ctx, "SELECT status,version FROM business WHERE id=?", id).Scan(&status, &version)
	return status, version, err
}

// Update represents two modes: business-only durable commit (followed by
// separate enqueue), or same-transaction business + outbox. expected is a CAS.
func (s *Store) Update(ctx context.Context, id, after, eventID string, expected int, atomic bool) (Event, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return Event{}, err
	}
	defer tx.Rollback()
	var e Event
	e.ID = eventID
	e.Aggregate = id
	e.After = after
	if err = tx.QueryRowContext(ctx, "SELECT status,version FROM business WHERE id=?", id).Scan(&e.Before, &e.Version); err != nil {
		return Event{}, err
	}
	if e.Version != expected {
		return Event{}, ErrConflict
	}
	e.Version++
	res, err := tx.ExecContext(ctx, "UPDATE business SET status=?,version=? WHERE id=? AND version=?", after, e.Version, id, expected)
	if err != nil {
		return Event{}, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return Event{}, err
	}
	if n != 1 {
		return Event{}, ErrConflict
	}
	if atomic {
		if _, err = tx.ExecContext(ctx, "INSERT INTO outbox(id,aggregate_id,version,before_value,after_value) VALUES(?,?,?,?,?)", e.ID, e.Aggregate, e.Version, e.Before, e.After); err != nil {
			return Event{}, err
		}
	}
	if err = tx.Commit(); err != nil {
		return Event{}, err
	}
	return e, nil
}

// Enqueue is a durable queue, but in a separate transaction from the mutation.
func (s *Store) Enqueue(ctx context.Context, e Event) error {
	_, err := s.DB.ExecContext(ctx, "INSERT INTO outbox(id,aggregate_id,version,before_value,after_value) VALUES(?,?,?,?,?)", e.ID, e.Aggregate, e.Version, e.Before, e.After)
	return err
}

type Claim struct {
	Event
	Attempt int
}

// ClaimNext uses a logical clock for deterministic tests. The attempt number is
// the fencing token. A dead predecessor intentionally blocks later events.
func (s *Store) ClaimNext(ctx context.Context, now time.Time, lease time.Duration) (Claim, error) {
	if lease <= 0 {
		return Claim{}, fmt.Errorf("invalid lease")
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return Claim{}, err
	}
	defer tx.Rollback()
	var c Claim
	err = tx.QueryRowContext(ctx, `SELECT o.id,o.aggregate_id,o.version,o.before_value,o.after_value,o.attempts
FROM outbox o WHERE ((o.state='pending' AND o.available_at<=?) OR (o.state='leased' AND o.lease_until<=?))
AND NOT EXISTS(SELECT 1 FROM outbox p WHERE p.aggregate_id=o.aggregate_id AND p.version<o.version AND p.state<>'done')
ORDER BY o.aggregate_id,o.version LIMIT 1`, now.UnixNano(), now.UnixNano()).Scan(&c.ID, &c.Aggregate, &c.Version, &c.Before, &c.After, &c.Attempt)
	if err != nil {
		return Claim{}, err
	}
	c.Attempt++
	res, err := tx.ExecContext(ctx, "UPDATE outbox SET state='leased',attempts=?,lease_until=? WHERE id=?", c.Attempt, now.Add(lease).UnixNano(), c.ID)
	if err != nil {
		return Claim{}, err
	}
	n, err := res.RowsAffected()
	if err != nil || n != 1 {
		return Claim{}, fmt.Errorf("claim failed: rows=%d err=%v", n, err)
	}
	if err = tx.Commit(); err != nil {
		return Claim{}, err
	}
	return c, nil
}
func checkLease(res sql.Result, err error) error {
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n != 1 {
		return ErrStaleLease
	}
	return nil
}
func (s *Store) Ack(ctx context.Context, c Claim, now time.Time) error {
	return checkLease(s.DB.ExecContext(ctx, "UPDATE outbox SET state='done',lease_until=0 WHERE id=? AND state='leased' AND attempts=? AND lease_until>?", c.ID, c.Attempt, now.UnixNano()))
}
func (s *Store) Fail(ctx context.Context, c Claim, now time.Time, delay time.Duration, maxAttempts int, cause string) error {
	state := "pending"
	if c.Attempt >= maxAttempts {
		state = "dead"
	}
	return checkLease(s.DB.ExecContext(ctx, "UPDATE outbox SET state=?,available_at=?,lease_until=0,last_error=? WHERE id=? AND state='leased' AND attempts=? AND lease_until>?", state, now.Add(delay).UnixNano(), cause, c.ID, c.Attempt, now.UnixNano()))
}

// LocalAction commits its effect and idempotency key together; this example
// effect is a row, not an external network request. Lease checked in same tx.
func (s *Store) LocalAction(ctx context.Context, c Claim, index int, value string, now time.Time) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var n int
	if err = tx.QueryRowContext(ctx, "SELECT count(*) FROM outbox WHERE id=? AND state='leased' AND attempts=? AND lease_until>?", c.ID, c.Attempt, now.UnixNano()).Scan(&n); err != nil {
		return err
	}
	if n != 1 {
		return ErrStaleLease
	}
	key := fmt.Sprintf("%s/action/%d", c.ID, index)
	if _, err = tx.ExecContext(ctx, "INSERT INTO local_effects(action_id,value) VALUES(?,?) ON CONFLICT(action_id) DO NOTHING", key, value); err != nil {
		return err
	}
	return tx.Commit()
}

// ExternalSink simulates a cooperating destination in a SEPARATE SQLite DB.
// A unique key supports idempotency; it is not a guarantee for arbitrary APIs.
func (s *Store) ExternalSink(ctx context.Context, key string) error {
	_, err := s.DB.ExecContext(ctx, "INSERT INTO local_effects(action_id,value) VALUES(?,'sent') ON CONFLICT(action_id) DO NOTHING", key)
	return err
}
