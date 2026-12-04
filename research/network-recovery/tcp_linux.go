//go:build linux && (amd64 || arm64)

package main

import (
	"encoding/binary"
	"fmt"
	"net"
	"syscall"
	"time"
	"unsafe"
)

// Linux UAPI tcp_info fixed prefix; never read past returned optlen.
// RTT, RTTVAR and RTO are microseconds. Counters are not timer events.
// Newer-kernel total RTO counters are collected separately via namespace MIB.
func tcpInfo(c *net.TCPConn)(fields,error){
	raw,err:=c.SyscallConn();if err!=nil{return nil,err}
	var b [256]byte
	n:=uint32(len(b))
	var callErr error
	err=raw.Control(func(fd uintptr){
		_,_,errno:=syscall.Syscall6(syscall.SYS_GETSOCKOPT,fd,uintptr(syscall.IPPROTO_TCP),uintptr(syscall.TCP_INFO),uintptr(unsafe.Pointer(&b[0])),uintptr(unsafe.Pointer(&n)),0)
		if errno!=0{callErr=errno}
	})
	if err!=nil{return nil,err};if callErr!=nil{return nil,callErr}
	if n<104{return nil,fmt.Errorf("short TCP_INFO: %d",n)}
	u32:=func(offset int)uint32{return binary.NativeEndian.Uint32(b[offset:offset+4])}
	return fields{"srtt_us":u32(68),"rttvar_us":u32(72),"rto_us":u32(8),"retransmits_current":b[2],"backoff":b[4],"ca_state":b[1],"cwnd_segments":u32(80),"unacked_segments":u32(24),"total_retrans":u32(100)},nil
}

func sampleTCP(c *net.TCPConn,r *recorder)func(){
	done,stopped:=make(chan struct{}),make(chan struct{})
	collect:=func(){f,err:=tcpInfo(c);if err!=nil{r.emit("tcp_sample_error",fields{"error":err.Error()});return};r.emit("tcp_info",f)}
	go func(){
		defer close(stopped)
		t:=time.NewTicker(20*time.Millisecond);defer t.Stop()
		collect()
		for{select{case <-done:collect();return;case <-t.C:collect()}}
	}()
	return func(){close(done);<-stopped}
}
