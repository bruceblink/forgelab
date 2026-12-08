package main

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

func must(ok bool, label string) {
	if !ok {
		panic(label)
	}
}
func read(p string) []byte {
	b, e := os.ReadFile(p)
	if e != nil {
		panic(e)
	}
	return b
}
func object(b []byte) map[string]any {
	d := json.NewDecoder(bytes.NewReader(b))
	d.UseNumber()
	var m map[string]any
	if e := d.Decode(&m); e != nil {
		panic(e)
	}
	return m
}
func obj(x any) map[string]any { return x.(map[string]any) }
func arr(x any) []any          { return x.([]any) }
func str(x any) string         { return x.(string) }
func num(x any) int64 {
	n, e := x.(json.Number).Int64()
	if e != nil {
		panic(e)
	}
	return n
}
func digest(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }
func canonical(x any) []byte {
	var b bytes.Buffer
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	if err := e.Encode(x); err != nil {
		panic(err)
	}
	return bytes.TrimSuffix(b.Bytes(), []byte{10})
}
func equal(a, b any) bool { return bytes.Equal(canonical(a), canonical(b)) }
func base64bytes(x any) []byte {
	b, e := base64.StdEncoding.Strict().DecodeString(str(x))
	if e != nil {
		panic(e)
	}
	return b
}
func projection(m map[string]any) string {
	files := []any{}
	for _, f := range arr(m["files"]) {
		d := obj(f)
		if d["role"] == "source" || d["role"] == "fixture" {
			files = append(files, map[string]any{"path": d["path"], "bytes": d["bytes"], "sha256": d["sha256"]})
		}
	}
	return digest(canonical(map[string]any{"module_path": m["module_path"], "files": files}))
}
func payloads(m map[string]any, gz []byte, tarBytes int64) (map[string][]byte, int64) {
	source := bytes.NewReader(gz)
	z, e := gzip.NewReader(source)
	if e != nil {
		panic(e)
	}
	z.Multistream(false)
	plain, e := io.ReadAll(io.LimitReader(z, 1024*1024))
	if e != nil {
		panic(e)
	}
	if e = z.Close(); e != nil {
		panic(e)
	}
	must(source.Len() == 0, "multiple gzip members or trailing bytes")
	must(int64(len(plain)) == tarBytes, "actual tar size")
	tr := tar.NewReader(bytes.NewReader(plain))
	files := map[string]map[string]any{}
	dirs := map[string]bool{}
	for _, v := range arr(m["files"]) {
		f := obj(v)
		p := str(f["path"])
		files[p] = f
		for d := path.Dir(p); d != "."; d = path.Dir(d) {
			dirs[d] = true
		}
	}
	seen := map[string]bool{}
	result := map[string][]byte{}
	var total int64
	for {
		h, e := tr.Next()
		if e == io.EOF {
			break
		}
		if e != nil {
			panic(e)
		}
		p := h.Name
		if h.Typeflag == tar.TypeDir {
			p = strings.TrimSuffix(p, "/")
		}
		must(!seen[p], "duplicate member")
		seen[p] = true
		must(h.Format == tar.FormatUSTAR, "USTAR")
		must(h.Uid == 0 && h.Gid == 0 && h.Uname == "" && h.Gname == "" && h.ModTime.Unix() == 0, "metadata")
		if h.Typeflag == tar.TypeDir {
			must(dirs[p] && h.Size == 0, "directory")
			continue
		}
		must(h.Typeflag == tar.TypeReg, "member type")
		f, ok := files[p]
		must(ok, "file set")
		must(h.Size == num(f["bytes"]), "size")
		b, e := io.ReadAll(io.LimitReader(tr, 1024*1024))
		if e != nil {
			panic(e)
		}
		must(int64(len(b)) == h.Size && digest(b) == str(f["sha256"]), "file digest "+p)
		total += int64(len(b))
		result[p] = b
	}
	must(len(result) == len(files), "missing files")
	return result, total
}
func main() {
	if len(os.Args) != 3 {
		panic("usage: review contract-root new-output-dir")
	}
	root, out := os.Args[1], os.Args[2]
	if err := os.Mkdir(out, 0700); err != nil {
		panic(err)
	}
	base := filepath.Join(root, "vectors/g1-candidate-20261207")
	mraw := read(filepath.Join(base, "manifest.json"))
	m0 := object(mraw)
	expected := object(read(filepath.Join(base, "expected.json")))
	canonicalBase := read(filepath.Join(base, "manifest.canonical.json"))
	must(bytes.Equal(canonical(m0), canonicalBase), "base canonical bytes")
	must(digest(canonicalBase) == expected["manifest_sha256"], "base manifest digest")
	must(projection(m0) == expected["base_module_sha256"], "base module digest")
	// Compare the independently fixed effective projection, not values obtained
	// from the tested JavaScript implementation.
	edit := obj(expected["edit"])
	edited := object(mraw)
	for _, f := range arr(edited["files"]) {
		d := obj(f)
		if d["path"] == edit["path"] {
			b := []byte(str(edit["source"]))
			d["bytes"] = json.Number(fmt.Sprint(len(b)))
			d["sha256"] = digest(b)
		}
	}
	must(projection(edited) == expected["effective_module_sha256"], "effective module digest")
	fmt.Println("GO COMPLETE FIXTURE CANONICAL/BASE/EFFECTIVE PASS", len(canonicalBase), digest(canonicalBase))
	// The reference DAG is explicit: choose the least ASCII zero-dependency
	// unit each time. The expected order was fixed by independent construction.
	dep := map[string]map[string]bool{}
	for _, v := range arr(m0["compile_units"]) {
		u := obj(v)
		id := str(u["id"])
		dep[id] = map[string]bool{}
		for _, x := range arr(u["imports"]) {
			i := obj(x)
			if i["provider"] == "unit" {
				dep[id][str(i["target"])] = true
			}
		}
	}
	order := []string{}
	for len(dep) > 0 {
		var ready []string
		for id, ds := range dep {
			if len(ds) == 0 {
				ready = append(ready, id)
			}
		}
		must(len(ready) > 0, "cycle")
		sort.Strings(ready)
		id := ready[0]
		order = append(order, id)
		delete(dep, id)
		for _, ds := range dep {
			delete(ds, id)
		}
	}
	must(equal(order, expected["order"]), "fixed compile order")
	fmt.Println("GO FIXED DAG PASS", len(order))
	corpus := object(read(filepath.Join(root, "vectors/g1-artifact-20261208.json")))
	bundle := object(read(filepath.Join(base, "bundle.json")))
	positive := 0
	all := 0
	for _, v := range arr(corpus["cases"]) {
		c := obj(v)
		id := str(c["id"])
		m := object(mraw)
		m["artifact"] = c["artifact"]
		replacements := map[string]any{}
		if xs, ok := c["replace_files"]; ok {
			for _, x := range arr(xs) {
				replacements[str(obj(x)["path"])] = x
			}
		}
		files := arr(m["files"])
		for i, f := range files {
			if x, ok := replacements[str(obj(f)["path"])]; ok {
				files[i] = x
			}
		}
		if xs, ok := c["extra_files"]; ok {
			files = append(files, arr(xs)...)
		}
		sort.Slice(files, func(i, j int) bool { return str(obj(files[i])["path"]) < str(obj(files[j])["path"]) })
		m["files"] = files
		must(digest(canonical(m)) == str(c["manifest_sha256"]), id+" canonical digest")
		chunks := c["chunks_base64"]
		if c["bundle"] == "base" {
			chunks = bundle["chunks"]
		}
		a := obj(m["artifact"])
		descs := arr(a["chunks"])
		var gz []byte
		for i, x := range arr(chunks) {
			b := base64bytes(x)
			d := obj(descs[i])
			must(num(d["index"]) == int64(i) && num(d["bytes"]) == int64(len(b)) && digest(b) == str(d["sha256"]), id+" chunk")
			gz = append(gz, b...)
		}
		must(int64(len(gz)) == num(a["bytes"]), id+" artifact length")
		if c["name"] == "whole bundle digest differs with valid chunks" {
			must(digest(gz) != a["sha256"], id+" bad bundle hash")
		} else {
			must(digest(gz) == a["sha256"], id+" artifact digest")
		}
		all++
		if c["expected"] != "PASS" {
			continue
		}
		data, total := payloads(m, gz, num(c["tar_bytes"]))
		must(total == num(c["expanded_bytes"]) && projection(m) == c["base_module_sha256"], id+" projection")
		// Repack the same verified positive files using Go 1.27.4 standard
		// archive/tar and gzip; new compressed identity is not a historical vector.
		var packed bytes.Buffer
		w, e := gzip.NewWriterLevel(&packed, gzip.BestCompression)
		if e != nil {
			panic(e)
		}
		w.Header.ModTime = time.Unix(0, 0)
		tw := tar.NewWriter(w)
		names := make([]string, 0, len(data))
		for p := range data {
			names = append(names, p)
		}
		sort.Strings(names)
		for _, p := range names {
			b := data[p]
			mode := int64(0644)
			if strings.HasPrefix(p, "tool/") {
				mode = 0755
			}
			h := &tar.Header{Name: p, Size: int64(len(b)), Mode: mode, Typeflag: tar.TypeReg, Format: tar.FormatUSTAR, ModTime: time.Unix(0, 0)}
			if e := tw.WriteHeader(h); e != nil {
				panic(e)
			}
			if _, e := tw.Write(b); e != nil {
				panic(e)
			}
		}
		if e := tw.Close(); e != nil {
			panic(e)
		}
		if e := w.Close(); e != nil {
			panic(e)
		}
		gz2 := packed.Bytes()
		half := len(gz2) / 2
		rawChunks := [][]byte{gz2[:half], gz2[half:]}
		ds := []any{}
		enc := []string{}
		for i, b := range rawChunks {
			ds = append(ds, map[string]any{"index": i, "bytes": len(b), "sha256": digest(b)})
			enc = append(enc, base64.StdEncoding.EncodeToString(b))
		}
		m["artifact"] = map[string]any{"bytes": len(gz2), "sha256": digest(gz2), "chunks": ds}
		registry := object(read(filepath.Join(base, "registry.json")))
		registry["manifest_sha256"] = digest(canonical(m))
		record := map[string]any{"id": id, "manifest": m, "registry": registry, "chunks": enc, "expected_base": c["base_module_sha256"], "expanded_bytes": total}
		if e := os.WriteFile(filepath.Join(out, id+".json"), canonical(record), 0600); e != nil {
			panic(e)
		}
		positive++
		fmt.Println("GO POSITIVE AND REPACK PASS", id, len(data), total, len(gz2))
	}
	fmt.Println("GO PINNED OUTER IDENTITIES PASS", all)
	fmt.Println("GO POSITIVE SETS PASS", positive)
}
