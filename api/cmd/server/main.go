package main

import (
 "encoding/json"
 "log"
 "net/http"
 "os"
 "time"
)

type course struct { Slug string `json:"slug"`; Title string `json:"title"` }
type runRequest struct { ExperimentID string `json:"experiment_id"` }

func routes() http.Handler {
 mux := http.NewServeMux()
 mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
  w.Header().Set("content-type", "application/json")
  _ = json.NewEncoder(w).Encode(map[string]string{"status":"ok","service":"forgelab-api"})
 })
 mux.HandleFunc("/api/v1/courses", func(w http.ResponseWriter, r *http.Request) {
  if r.Method != http.MethodGet { http.Error(w,"method not allowed",405); return }
  w.Header().Set("content-type","application/json")
  _ = json.NewEncoder(w).Encode([]course{{Slug:"backend-reliability",Title:"后端并发与可靠性"}})
 })
 mux.HandleFunc("/api/v1/runs", func(w http.ResponseWriter, r *http.Request) {
  if r.Method != http.MethodPost { http.Error(w,"method not allowed",405); return }
  var req runRequest
  if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.ExperimentID == "" { http.Error(w,"experiment_id is required",400); return }
  w.Header().Set("content-type","application/json"); w.WriteHeader(http.StatusAccepted)
  _ = json.NewEncoder(w).Encode(map[string]string{"run_id":"local-"+time.Now().UTC().Format("20060102T150405.000000000Z"),"state":"queued"})
 })
 return mux
}

func main() {
 addr := os.Getenv("FORGELAB_ADDR"); if addr == "" { addr = ":8080" }
 log.Printf("ForgeLab API listening on %s", addr)
 log.Fatal(http.ListenAndServe(addr, routes()))
}
