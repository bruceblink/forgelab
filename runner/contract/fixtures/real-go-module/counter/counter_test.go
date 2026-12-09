package counter

import "testing"

func TestValue(t *testing.T) {
	for _, tc := range []struct {
		name   string
		values []int
		want   int
	}{
		{"empty", nil, 0},
		{"signed", []int{7, -2, 3}, 8},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := Sum(tc.values); got != tc.want {
				t.Fatalf("Sum = %d, want %d", got, tc.want)
			}
		})
	}
}

func TestDifference(t *testing.T) {
	if got := Difference([]int{4, 6}, []int{3}); got != 7 {
		t.Fatalf("Difference = %d, want 7", got)
	}
}
