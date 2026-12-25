// Package report exposes a stable textual encoding of a sample summary.
package report

import (
	"fmt"

	"forgelab.example/sample-summary/stats"
)

// Format produces a version-prefixed record with decimal count, min and max.
// The prefix is part of the observable format contract.
func Format(samples []int32) string {
	s := stats.Compute(samples)
	return fmt.Sprintf("v1 count=%d min=%d max=%d", s.Count, s.Min, s.Max)
}
