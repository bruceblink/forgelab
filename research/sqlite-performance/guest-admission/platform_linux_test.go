//go:build linux

package admission

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"testing"
)

func TestGuestFilesystemSync(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "sync-probe")
	var fs syscall.Statfs_t
	must(t, "statfs", syscall.Statfs(dir, &fs))
	evidence(t, "filesystem", map[string]any{"os": runtime.GOOS, "arch": runtime.GOARCH, "go": runtime.Version(), "gomaxprocs": runtime.GOMAXPROCS(0), "temp_root": os.TempDir(), "statfs_type": fmt.Sprintf("0x%x", uint64(fs.Type)), "block_size": fs.Bsize})
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
	must(t, "create sync probe", err)
	defer f.Close()
	want := bytes.Repeat([]byte("FL-SYNC-"), 512)
	n, err := f.Write(want)
	must(t, "write", err)
	check(t, n == len(want), "short write")
	must(t, "fdatasync", syscall.Fdatasync(int(f.Fd())))
	want[0] = 'G'
	n, err = f.WriteAt(want[:1], 0)
	must(t, "write at", err)
	check(t, n == 1, "short write at")
	must(t, "fsync file", f.Sync())
	must(t, "close file", f.Close())
	final := filepath.Join(dir, "synced")
	must(t, "rename", os.Rename(path, final))
	d, err := os.Open(dir)
	must(t, "open directory", err)
	defer d.Close()
	must(t, "fsync directory", d.Sync())
	must(t, "close directory", d.Close())
	got, err := os.ReadFile(final)
	must(t, "reopen file", err)
	check(t, bytes.Equal(got, want), "synced bytes mismatch")
	evidence(t, "sync_returned_success", map[string]any{"fdatasync": true, "fsync_file": true, "fsync_directory": true, "rename_reopen_bytes": len(got), "power_loss_durability": "not_verified"})
}

func flock(f *os.File, kind int16) error {
	lk := syscall.Flock_t{Type: kind, Whence: 0, Start: 0, Len: 1}
	return syscall.FcntlFlock(f.Fd(), syscall.F_SETLK, &lk)
}

func TestGuestPOSIXLock(t *testing.T) {
	mode, path := childPath(t, "lock-probe", "locked", "released")
	if mode != "" {
		f, err := os.OpenFile(path, os.O_RDWR, 0)
		must(t, "child open lock file", err)
		defer f.Close()
		err = flock(f, syscall.F_WRLCK)
		if mode == "locked" {
			check(t, errors.Is(err, syscall.EAGAIN) || errors.Is(err, syscall.EACCES), "expected EAGAIN/EACCES, got %v", err)
		} else {
			must(t, "child acquire released POSIX lock", err)
			must(t, "child unlock", flock(f, syscall.F_UNLCK))
		}
		fmt.Println(marker(mode))
		return
	}
	path = filepath.Join(t.TempDir(), "lock-probe")
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
	must(t, "create lock file", err)
	defer f.Close()
	must(t, "parent POSIX record lock", flock(f, syscall.F_WRLCK))
	requireMarker(t, child(t, "locked", path, 0), "locked")
	must(t, "parent unlock", flock(f, syscall.F_UNLCK))
	requireMarker(t, child(t, "released", path, 0), "released")
	evidence(t, "posix_record_lock", map[string]any{"conflict_rejected": true, "acquire_after_release": true})
}

func TestGuestSharedMapping(t *testing.T) {
	mode, path := childPath(t, "map-probe", "mapping")
	if mode != "" {
		f, err := os.OpenFile(path, os.O_RDWR, 0)
		must(t, "child open mapping", err)
		defer f.Close()
		m, err := syscall.Mmap(int(f.Fd()), 0, 4096, syscall.PROT_READ|syscall.PROT_WRITE, syscall.MAP_SHARED)
		must(t, "child mmap", err)
		check(t, m[0] == 0x41, "child did not observe parent shared mapping")
		m[1] = 0x42
		must(t, "child munmap", syscall.Munmap(m))
		fmt.Println(marker(mode))
		return
	}
	path = filepath.Join(t.TempDir(), "map-probe")
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
	must(t, "create mapping", err)
	defer f.Close()
	must(t, "truncate mapping file", f.Truncate(4096))
	m, err := syscall.Mmap(int(f.Fd()), 0, 4096, syscall.PROT_READ|syscall.PROT_WRITE, syscall.MAP_SHARED)
	must(t, "parent mmap", err)
	defer func() { must(t, "parent munmap", syscall.Munmap(m)) }()
	m[0] = 0x41
	requireMarker(t, child(t, "mapping", path, 0), "mapping")
	check(t, m[1] == 0x42, "parent did not observe child shared mapping")
	evidence(t, "shared_mapping", map[string]any{"length": 4096, "parent_to_child": true, "child_to_parent": true})
}
