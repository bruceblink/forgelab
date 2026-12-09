package report

import (
	"fmt"

	"github.com/bruceblink/forgelab/runner/contract/fixtures/real-go-module/counter"
)

// Describe uses another module-owned package and a private helper.
func Describe(values []int) string {
	return fmt.Sprintf("%s%d", prefix(), counter.Sum(values))
}
