package report_test

import (
	"math"
	"testing"

	"forgelab.example/sample-summary/report"
)

func TestFormat(t *testing.T) {
	for _, c := range []struct {
		name string
		in   []int32
		want string
	}{
		{"empty", nil, "v2 count=0 min=0 max=0 span=0"},
		{"zero", []int32{0}, "v2 count=1 min=0 max=0 span=0"},
		{"signed", []int32{5, -2, 5}, "v2 count=3 min=-2 max=5 span=7"},
		{"extremes", []int32{math.MinInt32, math.MaxInt32}, "v2 count=2 min=-2147483648 max=2147483647 span=4294967295"},
	} {
		t.Run(c.name, func(t *testing.T) {
			if got := report.Format(c.in); got != c.want {
				t.Fatalf("got %q; want %q", got, c.want)
			}
		})
	}
}
