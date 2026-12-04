//go:build linux

package main

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/binary"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"os"
	"sync"
	"time"

	"github.com/quic-go/quic-go"
	"github.com/quic-go/quic-go/logging"
)

const alpn = "forgelab-network-recovery/1"

type fields map[string]any

type recorder struct {
	mu          sync.Mutex
	start       time.Time
	role, proto string
	enc         *json.Encoder
}

func (r *recorder) emit(name string, f fields) {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now()
	if f == nil {
		f = fields{}
	}
	f["event"], f["role"], f["protocol"] = name, r.role, r.proto
	f["t_us"], f["unix_ns"] = now.Sub(r.start).Microseconds(), now.UnixNano()
	if err := r.enc.Encode(f); err != nil {
		fmt.Fprintln(os.Stderr, "telemetry:", err)
		os.Exit(1)
	}
}

type options struct {
	role, proto, addr, cert, key, ready string
	chunk, count                        int
	total, idle, gap                    time.Duration
}

type channel interface {
	io.Reader
	io.Writer
	SetDeadline(time.Time) error
}

func quicConfig(r *recorder) *quic.Config {
	return &quic.Config{
		HandshakeIdleTimeout:    60 * time.Second,
		MaxIdleTimeout:          120 * time.Second,
		DisablePathMTUDiscovery: true,
		Tracer: func(_ context.Context, _ logging.Perspective, _ quic.ConnectionID) *logging.ConnectionTracer {
			return &logging.ConnectionTracer{
				UpdatedMetrics: func(s *logging.RTTStats, cwnd, inflight logging.ByteCount, packets int) {
					r.emit("quic_metrics", fields{"srtt_us": s.SmoothedRTT().Microseconds(), "rttvar_us": s.MeanDeviation().Microseconds(), "latest_rtt_us": s.LatestRTT().Microseconds(), "cwnd_bytes": cwnd, "inflight_bytes": inflight, "inflight_packets": packets})
				},
				ReceivedTransportParameters: func(p *logging.TransportParameters) {
					r.emit("quic_peer_parameters", fields{"max_ack_delay_us": p.MaxAckDelay.Microseconds()})
				},
				UpdatedPTOCount: func(n uint32) { r.emit("quic_pto_count", fields{"count": n}) },
				LossTimerExpired: func(t logging.TimerType, level logging.EncryptionLevel) {
					r.emit("quic_timer_expired", fields{"is_pto": t == logging.TimerTypePTO, "timer_type": int(t), "encryption_level": fmt.Sprint(level)})
				},
				SetLossTimer: func(t logging.TimerType, level logging.EncryptionLevel, deadline time.Time) {
					r.emit("quic_timer_set", fields{"is_pto": t == logging.TimerTypePTO, "encryption_level": fmt.Sprint(level), "timer_deadline_unix_ns": deadline.UnixNano()})
				},
				LostPacket: func(level logging.EncryptionLevel, pn logging.PacketNumber, reason logging.PacketLossReason) {
					r.emit("quic_packet_lost", fields{"packet": pn, "encryption_level": fmt.Sprint(level), "reason": fmt.Sprint(reason)})
				},
				AcknowledgedPacket: func(level logging.EncryptionLevel, pn logging.PacketNumber) {
					r.emit("quic_packet_acked", fields{"packet": pn, "encryption_level": fmt.Sprint(level)})
				},
			}
		},
	}
}

func tlsConfig(o options) (*tls.Config, error) {
	c := &tls.Config{MinVersion: tls.VersionTLS13, MaxVersion: tls.VersionTLS13, NextProtos: []string{alpn}}
	if o.role == "server" {
		p, err := tls.LoadX509KeyPair(o.cert, o.key)
		if err != nil {
			return nil, err
		}
		c.Certificates = []tls.Certificate{p}
	} else {
		b, err := os.ReadFile(o.cert)
		if err != nil {
			return nil, err
		}
		c.RootCAs = x509.NewCertPool()
		if !c.RootCAs.AppendCertsFromPEM(b) {
			return nil, errors.New("invalid certificate")
		}
		c.ServerName = "recovery.lab"
	}
	return c, nil
}

// Each request is an 8-byte sequence number followed by exactly chunk bytes.
// A receipt is an 8-byte cumulative count of validated payload bytes.
// The receipt is NOT a TCP/QUIC ACK and is NOT a durable disk checkpoint.
func fillPayload(b []byte, seq uint64) {
	for i := range b {
		b[i] = byte((uint64(i)*31 + seq*17) % 251)
	}
}

func writeAll(w io.Writer, b []byte) error {
	for len(b) > 0 {
		n, err := w.Write(b)
		if err != nil {
			return err
		}
		if n <= 0 || n > len(b) {
			return io.ErrShortWrite
		}
		b = b[n:]
	}
	return nil
}

func serveStream(s channel, o options, r *recorder) error {
	frame, expected := make([]byte, 8+o.chunk), make([]byte, o.chunk)
	ack := make([]byte, 8)
	for i := 0; i < o.count; i++ {
		if _, err := io.ReadFull(s, frame); err != nil {
			return err
		}
		seq := uint64(i + 1)
		fillPayload(expected, seq)
		if binary.BigEndian.Uint64(frame[:8]) != seq || !bytes.Equal(frame[8:], expected) {
			return errors.New("invalid request sequence or payload")
		}
		n := seq * uint64(o.chunk)
		r.emit("server_validated", fields{"seq": seq, "bytes": n})
		binary.BigEndian.PutUint64(ack, n)
		if err := writeAll(s, ack); err != nil {
			return err
		}
	}
	r.emit("server_all_receipts_written", nil)
	// Keep the connection open until the client closes; do not drop the final receipt.
	_, err := io.Copy(io.Discard, s)
	if errors.Is(err, io.EOF) {
		return nil
	}
	// A normal QUIC CONNECTION_CLOSE after all validated receipts were written
	// arrives as an application error with code zero, not necessarily stream EOF.
	var appErr *quic.ApplicationError
	if errors.As(err, &appErr) && appErr.Remote && appErr.ErrorCode == 0 {
		r.emit("peer_normal_close", nil)
		return nil
	}
	return err
}

func server(o options, r *recorder, cfg *tls.Config) error {
	ctx, cancel := context.WithTimeout(context.Background(), o.total+30*time.Second)
	defer cancel()
	ready := func() error {
		if o.ready != "" {
			return os.WriteFile(o.ready, []byte("ready\n"), 0600)
		}
		return nil
	}
	if o.proto == "tcp" {
		l, err := net.ListenTCP("tcp4", mustTCPAddr(o.addr))
		if err != nil {
			return err
		}
		defer l.Close()
		if err = l.SetDeadline(time.Now().Add(o.total + 10*time.Second)); err != nil {
			return err
		}
		if err = ready(); err != nil {
			return err
		}
		raw, err := l.AcceptTCP()
		if err != nil {
			return err
		}
		defer raw.Close()
		if err = raw.SetNoDelay(true); err != nil {
			return err
		}
		s := tls.Server(raw, cfg)
		if err = s.HandshakeContext(ctx); err != nil {
			return err
		}
		stop := sampleTCP(raw, r)
		defer stop()
		if err = s.SetDeadline(time.Now().Add(o.total + 10*time.Second)); err != nil {
			return err
		}
		return serveStream(s, o, r)
	}
	l, err := quic.ListenAddr(o.addr, cfg, quicConfig(r))
	if err != nil {
		return err
	}
	defer l.Close()
	if err = ready(); err != nil {
		return err
	}
	conn, err := l.Accept(ctx)
	if err != nil {
		return err
	}
	defer conn.CloseWithError(0, "server closed")
	s, err := conn.AcceptStream(ctx)
	if err != nil {
		return err
	}
	if err = s.SetDeadline(time.Now().Add(o.total + 10*time.Second)); err != nil {
		return err
	}
	return serveStream(s, o, r)
}

func mustTCPAddr(s string) *net.TCPAddr {
	a, err := net.ResolveTCPAddr("tcp4", s)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	return a
}

func nextDeadline(hard, last time.Time, idle time.Duration) (time.Time, string) {
	if idle > 0 && last.Add(idle).Before(hard) {
		return last.Add(idle), "progress_timeout"
	}
	return hard, "overall_deadline"
}

func timeoutStatus(err error, deadline time.Time, reason string) string {
	var ne net.Error
	if errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &ne) && ne.Timeout() && !time.Now().Before(deadline)) {
		return reason
	}
	return "transport_or_protocol_error"
}

func client(o options, r *recorder, cfg *tls.Config) int {
	r.emit("task_start", fields{"chunk": o.chunk, "count": o.count, "overall_us": o.total.Microseconds(), "idle_us": o.idle.Microseconds(), "gap_us": o.gap.Microseconds()})
	hard := time.Now().Add(o.total)
	ctx, cancel := context.WithDeadline(context.Background(), hard)
	defer cancel()
	var confirmed uint64
	terminalStatus := "transport_or_protocol_error"
	finish := func(status string, err error) int {
		terminalStatus = status
		f := fields{"status": status, "bytes": confirmed, "target_bytes": uint64(o.chunk) * uint64(o.count)}
		if err != nil {
			f["error"] = err.Error()
		}
		r.emit("task_end", f)
		if status == "completed" {
			return 0
		}
		if status == "progress_timeout" || status == "overall_deadline" {
			return 3
		}
		return 1
	}
	var s channel
	if o.proto == "tcp" {
		n, err := (&net.Dialer{}).DialContext(ctx, "tcp4", o.addr)
		if err != nil {
			return finish(timeoutStatus(err, hard, "overall_deadline"), err)
		}
		raw := n.(*net.TCPConn)
		defer raw.Close()
		if err = raw.SetNoDelay(true); err != nil {
			return finish("transport_or_protocol_error", err)
		}
		stop := sampleTCP(raw, r)
		defer stop()
		t := tls.Client(raw, cfg)
		if err = t.SetDeadline(hard); err != nil {
			return finish("transport_or_protocol_error", err)
		}
		if err = t.HandshakeContext(ctx); err != nil {
			return finish(timeoutStatus(err, hard, "overall_deadline"), err)
		}
		s = t
	} else {
		conn, err := quic.DialAddr(ctx, o.addr, cfg, quicConfig(r))
		if err != nil {
			return finish(timeoutStatus(err, hard, "overall_deadline"), err)
		}
		defer func() {
			if terminalStatus == "completed" {
				_ = conn.CloseWithError(0, "completed")
			} else {
				_ = conn.CloseWithError(1, terminalStatus)
			}
		}()
		st, err := conn.OpenStreamSync(ctx)
		if err != nil {
			return finish(timeoutStatus(err, hard, "overall_deadline"), err)
		}
		s = st
	}
	last := time.Now()
	r.emit("work_start", nil)
	frame, ack := make([]byte, 8+o.chunk), make([]byte, 8)
	for i := 0; i < o.count; i++ {
		deadline, reason := nextDeadline(hard, last, o.idle)
		if !time.Now().Before(deadline) {
			return finish(reason, context.DeadlineExceeded)
		}
		seq := uint64(i + 1)
		binary.BigEndian.PutUint64(frame[:8], seq)
		fillPayload(frame[8:], seq)
		if err := s.SetDeadline(deadline); err != nil {
			return finish("transport_or_protocol_error", err)
		}
		r.emit("request_start", fields{"seq": seq})
		if err := writeAll(s, frame); err != nil {
			return finish(timeoutStatus(err, deadline, reason), err)
		}
		if _, err := io.ReadFull(s, ack); err != nil {
			return finish(timeoutStatus(err, deadline, reason), err)
		}
		now := time.Now()
		if !now.Before(deadline) {
			return finish(reason, context.DeadlineExceeded)
		}
		want := seq * uint64(o.chunk)
		if binary.BigEndian.Uint64(ack) != want {
			return finish("transport_or_protocol_error", errors.New("invalid cumulative receipt"))
		}
		confirmed = want
		r.emit("progress", fields{"seq": seq, "bytes": confirmed, "gap_us": now.Sub(last).Microseconds()})
		last = now
		if i+1 < o.count && o.gap > 0 {
			d, reason := nextDeadline(hard, last, o.idle)
			wake := now.Add(o.gap)
			if !wake.Before(d) {
				time.Sleep(time.Until(d))
				return finish(reason, context.DeadlineExceeded)
			}
			select {
			case <-ctx.Done():
				return finish("overall_deadline", ctx.Err())
			case <-time.After(time.Until(wake)):
			}
		}
	}
	return finish("completed", nil)
}

func main() {
	var o options
	flag.StringVar(&o.role, "role", "client", "client or server")
	flag.StringVar(&o.proto, "protocol", "tcp", "tcp or quic")
	flag.StringVar(&o.addr, "addr", "10.77.2.2:4433", "listen/connect address")
	flag.StringVar(&o.cert, "cert", "cert.pem", "lab TLS certificate")
	flag.StringVar(&o.key, "key", "key.pem", "lab TLS private key (server only)")
	flag.StringVar(&o.ready, "ready", "", "server readiness file")
	flag.IntVar(&o.chunk, "chunk", 4096, "payload bytes per request")
	flag.IntVar(&o.count, "count", 120, "number of requests")
	flag.DurationVar(&o.total, "total", 45*time.Second, "overall client deadline including connection setup")
	flag.DurationVar(&o.idle, "idle", 0, "business progress deadline; 0 disables")
	flag.DurationVar(&o.gap, "gap", 25*time.Millisecond, "pacing delay between validated receipts and next request")
	flag.Parse()
	if (o.role != "client" && o.role != "server") || (o.proto != "tcp" && o.proto != "quic") || o.chunk < 1 || o.chunk > 1048576 || o.count < 1 || o.count > 1000000 || o.total <= 0 || o.idle < 0 || o.gap < 0 {
		fmt.Fprintln(os.Stderr, "invalid arguments")
		os.Exit(2)
	}
	r := &recorder{start: time.Now(), role: o.role, proto: o.proto, enc: json.NewEncoder(os.Stdout)}
	cfg, err := tlsConfig(o)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if o.role == "server" {
		if err = server(o, r, cfg); err != nil {
			r.emit("server_end", fields{"error": err.Error()})
			os.Exit(1)
		}
		r.emit("server_end", nil)
		return
	}
	os.Exit(client(o, r, cfg))
}
