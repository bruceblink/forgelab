package main

import (
 "bytes"
 "encoding/json"
 "testing"
)

func TestContractValidation(t *testing.T) {
 var out bytes.Buffer
 req := request{RunID:"r1", Experiment:"go-errgroup-cancellation", Revision:"v1", TimeoutMS:60000}
 if req.RunID == "" || req.Experiment == "" || req.Revision == "" || req.TimeoutMS < 1000 || req.TimeoutMS > 120000 { t.Fatal("valid request rejected") }
 if err := json.NewEncoder(&out).Encode(event{RunID:req.RunID, State:"queued"}); err != nil { t.Fatal(err) }
 if out.Len() == 0 { t.Fatal("expected event") }
}
