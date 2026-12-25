// Package report exposes a stable textual encoding of a sample summary.
package report

import (
	"fmt"

	"forgelab.example/sample-summary/stats"
)

// Format produces a version-prefixed record with decimal count, min, max and span.
// The prefix is part of the observable format contract.
func Format(samples []int32) string {
	s := stats.Compute(samples)
	span := int64(s.Max) - int64(s.Min)
	return fmt.Sprintf("v2 count=%d min=%d max=%d span=%d", s.Count, s.Min, s.Max, span)
}
