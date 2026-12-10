package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestEditAdmission(t *testing.T) {
	const base = "package taskgroup\nimport \"context\"\nfunc F(_ context.Context) {}\n"
	const constrained = "//go:build linux && arm64 && arm64.v8.0\n// +build linux,arm64,arm64.v8.0\n\n" + base
	tests := []struct {
		name, before, after, filename, want string
		imports                             []string
	}{
		{"body change", base, base + "func G() int { return 2 }\n", "run.go", "", []string{"context"}},
		{"remove import", base, "package taskgroup\nfunc F() {}\n", "run.go", "", []string{"context"}},
		{"bound additional import", base, "package taskgroup\nimport \"fmt\"\nfunc F(){fmt.Println(1)}\n", "run.go", "", []string{"context", "fmt"}},
		{"wrong package", base, strings.Replace(base, "taskgroup", "main", 1), "run.go", editConstraint, []string{"context"}},
		{"syntax", base, "package taskgroup\nfunc F( {", "run.go", compileSyntax, nil},
		{"unbound import", base, "package taskgroup\nimport \"fmt\"\n", "run.go", importUnbound, []string{"context"}},
		{"escaped unbound import", base, "package taskgroup\nimport \"f\\x6dt\"\n", "run.go", importUnbound, []string{"context"}},
		{"cgo import", base, "package taskgroup\nimport \"C\"\n", "run.go", importUnbound, []string{"context"}},
		{"new build tag", base, "//go:build linux\n\n" + base, "run.go", editConstraint, []string{"context"}},
		{"new legacy tag", base, "// +build linux\n\n" + base, "run.go", editConstraint, []string{"context"}},
		{"unchanged target tags", constrained, constrained + "func G(){}\n", "run.go", "", []string{"context"}},
		{"changed target tag", constrained, strings.Replace(constrained, "arm64.v8.0", "arm64.v8.1", 1), "run.go", editConstraint, []string{"context"}},
		{"moved legacy tag", constrained, strings.Replace(constrained, "\n\npackage", "\npackage", 1), "run.go", editConstraint, []string{"context"}},
		{"inactive filename", base, base, "run_amd64.go", editConstraint, []string{"context"}},
		{"test filename", base, base, "run_test.go", editConstraint, []string{"context"}},
		{"compiler directive", base, base + "//go:linkname X runtime.X\nfunc X()\n", "run.go", editConstraint, []string{"context"}},
		{"embedding", base, base + "//go:embed secrets\nvar text string\n", "run.go", editConstraint, []string{"context"}},
		{"line mapping", base, base + "//line fake.go:1\nfunc X(){}\n", "run.go", editConstraint, []string{"context"}},
		{"block line mapping", base, base + "/*line fake.go:1*/\nfunc X(){}\n", "run.go", editConstraint, []string{"context"}},
		{"comment text not directive", base, base + "// Explanation mentions //go:build\n", "run.go", "", []string{"context"}},
		{"over budget", base, base + strings.Repeat(" ", 65536), "run.go", editContent, []string{"context"}},
		{"bad UTF-8", base, base + "\xff", "run.go", editContent, []string{"context"}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			old := filepath.Join(root, "old", tc.filename)
			repl := filepath.Join(root, "new", tc.filename)
			for _, f := range []string{old, repl} {
				if err := os.MkdirAll(filepath.Dir(f), 0700); err != nil {
					t.Fatal(err)
				}
			}
			if err := os.WriteFile(old, []byte(tc.before), 0600); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(repl, []byte(tc.after), 0600); err != nil {
				t.Fatal(err)
			}
			if got := validateReplacement(old, repl, "taskgroup", tc.imports); got != tc.want {
				t.Fatalf("verdict %q, want %q", got, tc.want)
			}
		})
	}
}
