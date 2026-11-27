//go:build negative_control

package main

import (
	"github.com/bruceblink/forgelab/experiments/go-errgroup-cancellation/internal/acceptance"
	"testing"
)

func TestCancellationPropagates(t *testing.T) { acceptance.CancellationPropagates(t, run) }
func TestFirstErrorReturned(t *testing.T)     { acceptance.FirstErrorReturned(t, run) }
func TestAllWorkersExit(t *testing.T)         { acceptance.AllWorkersExit(t, run) }
func TestParentCancellation(t *testing.T)     { acceptance.ParentCancellation(t, run) }
func TestSuccess(t *testing.T)                { acceptance.Success(t, run) }
