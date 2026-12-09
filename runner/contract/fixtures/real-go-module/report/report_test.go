package report

import "testing"

// Deliberately shares its name with counter.TestValue.
func TestValue(t *testing.T) {
	if got := prefix(); got != "total=" {
		t.Fatalf("prefix = %q", got)
	}
	if got := Describe([]int{2, 5}); got != "total=7" {
		t.Fatalf("Describe = %q", got)
	}
}
