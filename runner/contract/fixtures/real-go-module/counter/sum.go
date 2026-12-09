package counter

// Sum adds the fixed sample values without modifying the input slice.
func Sum(values []int) int {
	total := 0
	for _, value := range values {
		total += value
	}
	return total
}
