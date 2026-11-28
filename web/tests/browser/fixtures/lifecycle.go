// CI-only executable. Never copy it into public/ or dist/.
package main

import (
  "fmt"
  "strings"
)

var mode = "busy"

func main() {
  switch mode {
  case "busy":
    fmt.Println("FORGELAB_BUSY_STARTED")
    for {}
  case "overflow":
    // Synthetic acceptance-shaped lines deliberately test fail-closed truncation.
    // This executable is not a learning experiment and is never distributed.
    for _, name := range []string{"TestCancellationPropagates","TestFirstErrorReturned","TestAllWorkersExit","TestParentCancellation","TestSuccess"} {
      fmt.Printf("--- PASS: %s (0.00s)\n", name)
    }
    fmt.Println(strings.Repeat("x", 70*1024))
  default:
    panic("unknown fixture mode")
  }
}
