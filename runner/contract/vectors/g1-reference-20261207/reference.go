// Independent codec/parser check only; not the production Manifest validator.
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"regexp"
	"strconv"
	"unicode/utf8"
)

type V struct {
	ID        string `json:"id"`
	RawJSON   string `json:"raw_json"`
	RawHex    string `json:"raw_hex"`
	Canonical string `json:"expected_canonical_utf8"`
	Hash      string `json:"expected_sha256"`
	Expected  struct {
		Code string `json:"error_code"`
	} `json:"expected"`
}

var integer = regexp.MustCompile("^(0|[1-9][0-9]*)$")

func reject(code string) error { return fmt.Errorf("%s", code) }
func ascii(s string) bool {
	for _, r := range s {
		if r < 32 || r > 126 {
			return false
		}
	}
	return true
}
func tok(d *json.Decoder, depth int) (any, error) {
	if depth > 24 {
		return nil, reject("LIMIT")
	}
	t, e := d.Token()
	if e != nil {
		return nil, reject("JSON_SYNTAX")
	}
	switch v := t.(type) {
	case json.Delim:
		if v == '{' {
			o := map[string]any{}
			for d.More() {
				k, e := d.Token()
				if e != nil {
					return nil, reject("JSON_SYNTAX")
				}
				key, ok := k.(string)
				if !ok {
					return nil, reject("JSON_SYNTAX")
				}
				if !ascii(key) {
					return nil, reject("SCHEMA")
				}
				if _, ok = o[key]; ok {
					return nil, reject("DUPLICATE_KEY")
				}
				o[key], e = tok(d, depth+1)
				if e != nil {
					return nil, e
				}
			}
			e2, e := d.Token()
			if e != nil || e2 != json.Delim('}') {
				return nil, reject("JSON_SYNTAX")
			}
			return o, nil
		}
		if v == '[' {
			a := []any{}
			for d.More() {
				x, e := tok(d, depth+1)
				if e != nil {
					return nil, e
				}
				a = append(a, x)
			}
			e2, e := d.Token()
			if e != nil || e2 != json.Delim(']') {
				return nil, reject("JSON_SYNTAX")
			}
			return a, nil
		}
		return nil, reject("JSON_SYNTAX")
	case string:
		if !ascii(v) {
			return nil, reject("SCHEMA")
		}
		return v, nil
	case json.Number:
		n, e := strconv.ParseUint(string(v), 10, 53)
		if !integer.MatchString(string(v)) || e != nil || n > 9007199254740991 {
			return nil, reject("INVALID_NUMBER")
		}
		return n, nil
	case bool:
		return v, nil
	case nil:
		return nil, reject("SCHEMA")
	default:
		return nil, reject("JSON_SYNTAX")
	}
}
func parse(b []byte) (any, error) {
	if len(b) > 262144 {
		return nil, reject("MANIFEST_SIZE")
	}
	if bytes.HasPrefix(b, []byte{239, 187, 191}) || !utf8.Valid(b) {
		return nil, reject("MANIFEST_ENCODING")
	}
	d := json.NewDecoder(bytes.NewReader(b))
	d.UseNumber()
	x, e := tok(d, 0)
	if e != nil {
		return nil, e
	}
	if _, e = d.Token(); e != io.EOF {
		return nil, reject("JSON_SYNTAX")
	}
	if _, ok := x.(map[string]any); !ok {
		return nil, reject("SCHEMA")
	}
	return x, nil
}
func raw(v V) []byte {
	if v.RawHex != "" {
		b, e := hex.DecodeString(v.RawHex)
		if e != nil {
			panic(e)
		}
		return b
	}
	return []byte(v.RawJSON)
}
func main() {
	b, e := os.ReadFile("canonical-vectors.json")
	if e != nil {
		panic(e)
	}
	var vs struct {
		Positive []V `json:"canonical_codec"`
		Negative []V `json:"negative_manifests"`
	}
	if e = json.Unmarshal(b, &vs); e != nil {
		panic(e)
	}
	for _, v := range vs.Positive {
		x, e := parse(raw(v))
		if e != nil {
			panic(e)
		}
		var out bytes.Buffer
		enc := json.NewEncoder(&out)
		enc.SetEscapeHTML(false)
		if e = enc.Encode(x); e != nil {
			panic(e)
		}
		c := bytes.TrimSuffix(out.Bytes(), []byte{10})
		if string(c) != v.Canonical || fmt.Sprintf("%x", sha256.Sum256(c)) != v.Hash {
			panic(v.ID)
		}
		fmt.Println("PASS", v.ID)
	}
	for _, v := range vs.Negative {
		_, e := parse(raw(v))
		if e == nil || e.Error() != v.Expected.Code {
			panic(fmt.Sprintf("%s: %v want %s", v.ID, e, v.Expected.Code))
		}
		fmt.Println("PASS", v.ID)
	}
	fmt.Println("Go reference: 20/20")
}
