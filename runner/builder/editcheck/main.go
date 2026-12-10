// Trusted source admission tool, built with Go 1.27.4 for linux/arm64.
// It parses source; it never compiles or executes user code.
package main

import (
	"bytes"
	"fmt"
	"go/ast"
	"go/build"
	"go/build/constraint"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"
)

const (
	editContent    = "EDIT_CONTENT"
	editConstraint = "EDIT_CONSTRAINT"
	compileSyntax  = "COMPILE_SYNTAX"
	importUnbound  = "IMPORT_UNBOUND"
)

type sourceInfo struct {
	file        *ast.File
	header      []byte
	constraints []string
}

func parseSource(name string, raw []byte) (sourceInfo, string) {
	if !utf8.Valid(raw) {
		return sourceInfo{}, editContent
	}
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, name, raw, parser.ParseComments|parser.AllErrors|parser.SkipObjectResolution)
	if err != nil || f == nil {
		return sourceInfo{}, compileSyntax
	}
	info := sourceInfo{file: f, header: raw[:fset.PositionFor(f.Package, false).Offset]}
	for _, group := range f.Comments {
		for _, c := range group.List {
			text := c.Text
			if constraint.IsGoBuild(text) || constraint.IsPlusBuild(text) {
				if c.Pos() >= f.Package {
					return sourceInfo{}, editConstraint
				}
				if _, err := constraint.Parse(text); err != nil {
					return sourceInfo{}, editConstraint
				}
				info.constraints = append(info.constraints, text)
				continue
			}
			// Reject compiler, linker, embedding and line-mapping directives.
			// In this initial controlled editing scope none are needed.
			if strings.HasPrefix(text, "//go:") ||
				strings.HasPrefix(text, "//line ") || strings.HasPrefix(text, "/*line ") ||
				strings.HasPrefix(text, "//line\t") || strings.HasPrefix(text, "/*line\t") {
				return sourceInfo{}, editConstraint
			}
		}
	}
	return info, ""
}

func targetContext() build.Context {
	ctx := build.Default
	ctx.GOOS, ctx.GOARCH, ctx.CgoEnabled = "linux", "arm64", false
	ctx.BuildTags = nil
	ctx.ToolTags = nil
	for _, tag := range build.Default.ToolTags {
		if strings.HasPrefix(tag, "goexperiment.") {
			ctx.ToolTags = append(ctx.ToolTags, tag)
		}
	}
	ctx.ToolTags = append(ctx.ToolTags, "arm64.v8.0")
	return ctx
}

func validateReplacement(original, replacement, expectedPackage string, allowed []string) string {
	baseName := filepath.Base(original)
	if filepath.Base(replacement) != baseName || !strings.HasSuffix(baseName, ".go") ||
		strings.HasSuffix(baseName, "_test.go") {
		return editConstraint
	}
	old, err := os.ReadFile(original)
	if err != nil {
		return editContent
	}
	raw, err := os.ReadFile(replacement)
	if err != nil || len(raw) > 65536 {
		return editContent
	}
	before, verdict := parseSource(baseName, old)
	if verdict != "" {
		return editConstraint // fixed source must be understood by this trusted checker
	}
	after, verdict := parseSource(baseName, raw)
	if verdict != "" {
		return verdict
	}
	if before.file.Name.Name != expectedPackage || after.file.Name.Name != expectedPackage {
		return editConstraint
	}
	if !slices.Equal(before.constraints, after.constraints) {
		return editConstraint
	}
	// With constraints present, retain the entire leading header exactly.
	// This prevents moving a legacy +build comment to a position where it
	// becomes inactive while leaving its literal text unchanged.
	if len(before.constraints) != 0 && !bytes.Equal(before.header, after.header) {
		return editConstraint
	}
	ctx := targetContext()
	for _, name := range []string{original, replacement} {
		active, err := ctx.MatchFile(filepath.Dir(name), filepath.Base(name))
		if err != nil || !active {
			return editConstraint
		}
	}
	allowedSet := make(map[string]bool, len(allowed))
	for _, name := range allowed {
		if name == "C" || name == "" || allowedSet[name] {
			return editConstraint
		}
		allowedSet[name] = true
	}
	for _, imp := range after.file.Imports {
		name, err := strconv.Unquote(imp.Path.Value)
		if err != nil {
			return compileSyntax
		}
		if name == "C" || !allowedSet[name] {
			return importUnbound
		}
	}
	return ""
}

func main() {
	if len(os.Args) == 2 && os.Args[1] == "-V=full" {
		fmt.Println("editcheck version", runtime.Version())
		return
	}
	if len(os.Args) < 5 || os.Args[1] != "check" {
		fmt.Println(editContent)
		os.Exit(1)
	}
	verdict := validateReplacement(os.Args[2], os.Args[3], os.Args[4], os.Args[5:])
	if verdict != "" {
		fmt.Println(verdict)
		os.Exit(1)
	}
	fmt.Println("OK")
}
