package report_test

import (
	"os"
	"testing"

	"github.com/bruceblink/forgelab/runner/contract/fixtures/real-go-module/report"
)

// Exercise the actual external-test variant and package-relative fixture.
func TestPublicAPI(t *testing.T) {
	if got := report.Describe([]int{9, -4, 3}); got != "total=8" {
		t.Fatalf("Describe = %q", got)
	}
}

func TestFixture(t *testing.T) {
	want, err := os.ReadFile("testdata/expected.txt")
	if err != nil {
		t.Fatal(err)
	}
	if got := report.Describe([]int{4, 5}) + "\n"; got != string(want) {
		t.Fatalf("fixture comparison: got %q, want %q", got, want)
	}
}
