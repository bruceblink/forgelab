// Package stats summarizes bounded integer samples with deterministic semantics.
package stats

// Summary is the count and inclusive range of samples. Empty input has zero
// count and zero bounds; Count distinguishes empty input from a zero sample.
type Summary struct {
	Count int
	Min   int32
	Max   int32
}

// Compute does not mutate input and does not add values (so there is no
// accumulation overflow for int32 samples).
func Compute(samples []int32) Summary {
	if len(samples) == 0 {
		return Summary{}
	}
	out := Summary{Count: len(samples), Min: samples[0], Max: samples[0]}
	for _, n := range samples[1:] {
		if n < out.Min {
			out.Min = n
		}
		if n > out.Max {
			out.Max = n
		}
	}
	return out
}
