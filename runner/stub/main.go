package main

import (
 "bufio"
 "encoding/json"
 "fmt"
 "os"
)

type request struct {
 RunID string `json:"run_id"`
 Experiment string `json:"experiment"`
 Revision string `json:"revision"`
 TimeoutMS int `json:"timeout_ms"`
}

type event struct {
 RunID string `json:"run_id"`
 State string `json:"state"`
 Message string `json:"message,omitempty"`
}

func main() {
 scanner := bufio.NewScanner(os.Stdin)
 encoder := json.NewEncoder(os.Stdout)
 for scanner.Scan() {
  var req request
  if err := json.Unmarshal(scanner.Bytes(), &req); err != nil {
   _ = encoder.Encode(event{State:"failed", Message:"invalid json"})
   continue
  }
  if req.RunID == "" || req.Experiment == "" || req.Revision == "" {
   _ = encoder.Encode(event{RunID:req.RunID, State:"failed", Message:"missing required field"})
   continue
  }
  if req.TimeoutMS < 1000 || req.TimeoutMS > 120000 {
   _ = encoder.Encode(event{RunID:req.RunID, State:"failed", Message:"timeout_ms outside contract"})
   continue
  }
  _ = encoder.Encode(event{RunID:req.RunID, State:"queued"})
  _ = encoder.Encode(event{RunID:req.RunID, State:"succeeded", Message:fmt.Sprintf("fixture %s accepted", req.Experiment)})
 }
}
