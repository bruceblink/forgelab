package stats

import (
	"math"
	"reflect"
	"slices"
	"testing"
)

func TestCompute(t *testing.T) {
	cases := []struct {
		name string
		in   []int32
		want Summary
	}{
		{"empty", nil, Summary{}},
		{"zero", []int32{0}, Summary{Count: 1}},
		{"range", []int32{4, -2, 7, -2}, Summary{Count: 4, Min: -2, Max: 7}},
		{"extremes", []int32{math.MaxInt32, math.MinInt32}, Summary{Count: 2, Min: math.MinInt32, Max: math.MaxInt32}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			before := slices.Clone(c.in)
			if got := Compute(c.in); got != c.want {
				t.Fatalf("got %+v; want %+v", got, c.want)
			}
			if !reflect.DeepEqual(c.in, before) {
				t.Fatal("input mutated")
			}
		})
	}
}
