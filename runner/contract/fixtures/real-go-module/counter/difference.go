package counter

// Difference returns the difference between the two totals.
func Difference(left, right []int) int {
	return Sum(left) - Sum(right)
}
