// ForgeLab trusted local Runner. This is not a production sandbox.
package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

type request struct {
	RunID      string `json:"run_id"`
	Experiment string `json:"experiment"`
	Revision   string `json:"revision"`
	TimeoutMS  int    `json:"timeout_ms"`
}

type event struct {
	RunID      string  `json:"run_id"`
	Experiment string  `json:"experiment,omitempty"`
	Revision   string  `json:"revision,omitempty"`
	State      string  `json:"state"`
	Message    string  `json:"message,omitempty"`
	Result     *result `json:"result,omitempty"`
}

// Only exact protocol keys are accepted, with no duplicates or trailing JSON.
func decode(line []byte) (request, error) {
	var req request
	d := json.NewDecoder(bytes.NewReader(line))
	tok, err := d.Token()
	if err != nil || tok != json.Delim('{') {
		return req, errors.New("expected a JSON object")
	}
	seen := map[string]bool{}
	for d.More() {
		tok, err = d.Token()
		if err != nil {
			return req, err
		}
		key, ok := tok.(string)
		if !ok || seen[key] {
			return req, errors.New("duplicate or invalid field")
		}
		seen[key] = true
		var target any
		switch key {
		case "run_id":
			target = &req.RunID
		case "experiment":
			target = &req.Experiment
		case "revision":
			target = &req.Revision
		case "timeout_ms":
			target = &req.TimeoutMS
		default:
			return req, fmt.Errorf("unknown field %q", key)
		}
		var raw json.RawMessage
		if err = d.Decode(&raw); err != nil {
			return req, err
		}
		if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
			return req, errors.New("null field")
		}
		if err = json.Unmarshal(raw, target); err != nil {
			return req, err
		}
	}
	if _, err = d.Token(); err != nil {
		return req, err
	}
	if _, err = d.Token(); err != io.EOF {
		return req, errors.New("trailing JSON data")
	}
	return req, nil
}

func validate(req request) (fixture, error) {
	if strings.TrimSpace(req.RunID) == "" || len(req.RunID) > 128 || req.Experiment == "" || req.Revision == "" {
		return fixture{}, errors.New("invalid required field (run_id: 1–128 bytes)")
	}
	if req.TimeoutMS < 1000 || req.TimeoutMS > 120000 {
		return fixture{}, errors.New("timeout_ms outside contract")
	}
	return lookup(req.Experiment, req.Revision)
}

// The only injected executor is internal, for testing the protocol independently.
type executor func(context.Context, fixture) (string, string, *result)

func handle(parent context.Context, line []byte, emit func(event) error, execute executor) error {
	req, err := decode(line)
	e := event{RunID: req.RunID, Experiment: req.Experiment, Revision: req.Revision}
	if err != nil {
		e.State = "failed"
		e.Message = "invalid request: " + err.Error()
		return emit(e)
	}
	f, err := validate(req)
	if err != nil {
		e.State = "failed"
		e.Message = err.Error()
		return emit(e)
	}
	if parent.Err() != nil {
		return parent.Err()
	}
	e.State = "queued"
	if err := emit(e); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(parent, time.Duration(req.TimeoutMS)*time.Millisecond)
	defer cancel()
	e.State = "running"
	if err := emit(e); err != nil {
		return err
	}
	e.State, e.Message, e.Result = execute(ctx, f)
	return emit(e)
}

type inputLine struct {
	line []byte
	err  error
}

// Sequential JSONL; EOF ends admission, not an already accepted run.
// On cancellation we stop admission even if stdin is still open. The scanner
// goroutine is released by stdin.Close in main (or process exit for a pipe).
func serve(ctx context.Context, in io.Reader, out io.Writer, execute executor) error {
	lines := make(chan inputLine)
	stop := make(chan struct{})
	defer close(stop)
	go func() {
		defer close(lines)
		s := bufio.NewScanner(in)
		s.Buffer(make([]byte, 4096), 64*1024)
		for s.Scan() {
			select {
			case lines <- inputLine{line: bytes.Clone(s.Bytes())}:
			case <-stop:
				return
			}
		}
		if err := s.Err(); err != nil {
			select {
			case lines <- inputLine{err: err}:
			case <-stop:
			}
		}
	}()
	enc := json.NewEncoder(out)
	for {
		select {
		case <-ctx.Done():
			return nil
		case next, ok := <-lines:
			if !ok {
				return nil
			}
			if next.err != nil {
				return next.err
			}
			if ctx.Err() != nil {
				return nil
			}
			if err := handle(ctx, next.line, func(e event) error { return enc.Encode(e) }, execute); err != nil {
				if errors.Is(err, context.Canceled) {
					return nil
				}
				return err
			}
		}
	}
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	defer os.Stdin.Close()
	if err := serve(ctx, os.Stdin, os.Stdout, executeLocal); err != nil {
		fmt.Fprintln(os.Stderr, "runner:", err)
		os.Exit(1)
	}
}
