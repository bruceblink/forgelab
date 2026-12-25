package report_test

import (
	"testing"

	"forgelab.example/sample-summary/report"
)

func TestFormat(t *testing.T) {
	for _, c := range []struct {
		name string
		in   []int32
		want string
	}{
		{"empty", nil, "v1 count=0 min=0 max=0"},
		{"zero", []int32{0}, "v1 count=1 min=0 max=0"},
		{"signed", []int32{5, -2, 5}, "v1 count=3 min=-2 max=5"},
	} {
		t.Run(c.name, func(t *testing.T) {
			if got := report.Format(c.in); got != c.want {
				t.Fatalf("got %q; want %q", got, c.want)
			}
		})
	}
}
