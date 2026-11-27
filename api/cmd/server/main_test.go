package main

import (
 "net/http"
 "net/http/httptest"
 "strings"
 "testing"
)

func TestHealthz(t *testing.T) {
 req := httptest.NewRequest(http.MethodGet, "/healthz", nil); rec := httptest.NewRecorder()
 routes().ServeHTTP(rec, req)
 if rec.Code != http.StatusOK { t.Fatalf("status = %d, want 200", rec.Code) }
}
func TestRunValidation(t *testing.T) {
 req := httptest.NewRequest(http.MethodPost, "/api/v1/runs", strings.NewReader("{}")); rec := httptest.NewRecorder()
 routes().ServeHTTP(rec, req)
 if rec.Code != http.StatusBadRequest { t.Fatalf("status = %d, want 400", rec.Code) }
}
