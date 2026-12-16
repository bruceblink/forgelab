// Package lab is an independent, reduced behavioral model, not LibreDesk source.
package lab

import (
	"context"
	"sync"
	"sync/atomic"
)

type Event struct {
	ID, Aggregate, Before, After string
	Actor, Version               int
}

type Baseline struct {
	Queue         chan Event
	closed        bool
	mu            sync.RWMutex
	workers       sync.WaitGroup
	dropped       atomic.Int64
	suppressionMu sync.Mutex
	suppression   map[string]int
	SystemActor   int
}

func NewBaseline(n int) *Baseline {
	return &Baseline{Queue: make(chan Event, n), suppression: make(map[string]int), SystemActor: 1}
}
func (b *Baseline) Suppress(id string) {
	b.suppressionMu.Lock()
	defer b.suppressionMu.Unlock()
	b.suppression[id]++
}
func (b *Baseline) Unsuppress(id string) {
	b.suppressionMu.Lock()
	defer b.suppressionMu.Unlock()
	if b.suppression[id] <= 1 {
		delete(b.suppression, id)
	} else {
		b.suppression[id]--
	}
}
func (b *Baseline) suppressed(id string) bool {
	b.suppressionMu.Lock()
	defer b.suppressionMu.Unlock()
	return b.suppression[id] > 0
}

// Submit mirrors the update event path. No delivery receipt is returned.
func (b *Baseline) Submit(e Event) {
	if e.Actor == b.SystemActor && b.suppressed(e.Aggregate) {
		return
	}
	b.mu.RLock()
	defer b.mu.RUnlock()
	if b.closed {
		return
	}
	select {
	case b.Queue <- e:
	default:
		b.dropped.Add(1)
	}
}

// Tick deliberately bypasses the closed lock and context, like the timer branch.
func (b *Baseline) Tick() { b.Queue <- Event{ID: "timer"} }
func (b *Baseline) Start(ctx context.Context, n int, handle func(Event)) {
	for i := 0; i < n; i++ {
		b.workers.Add(1)
		go func() {
			defer b.workers.Done()
			for {
				select {
				case <-ctx.Done():
					return
				case e, ok := <-b.Queue:
					if !ok {
						return
					}
					handle(e)
				}
			}
		}()
	}
}
func (b *Baseline) Close() {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.closed {
		return
	}
	b.closed = true
	close(b.Queue)
	b.workers.Wait()
}

// ExecuteFirstMatch models a matched rule: even on error it attempts later
// actions, and the next rule is not evaluated.
func (b *Baseline) ExecuteFirstMatch(e Event, actions []func() error) (failed int) {
	b.Suppress(e.Aggregate)
	for _, action := range actions {
		if action() != nil {
			failed++
		}
	}
	b.Unsuppress(e.Aggregate)
	return failed
}

// SendTimer is a small alternative whose producer can stop on cancellation.
// Its owner must join all producers before closing q.
func SendTimer(ctx context.Context, q chan<- Event) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case q <- Event{ID: "timer"}:
		return nil
	}
}
