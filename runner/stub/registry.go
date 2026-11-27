package main

import (
	"fmt"
)

// Set only by build-local.sh from the compiled and reviewed v1 fixture.
// An ordinary go run/go build has no trusted artifact and fails closed.
var fixtureSHA256 string

type fixture struct {
	filename string
	digest   string
	checks   []string
}

func lookup(experiment, revision string) (fixture, error) {
	if experiment != "go-errgroup-cancellation" {
		return fixture{}, fmt.Errorf("unknown experiment")
	}
	if revision != "v1" {
		return fixture{}, fmt.Errorf("unsupported revision")
	}
	return fixture{
		filename: "go-errgroup-cancellation-v1.test",
		digest:   fixtureSHA256,
		checks:   []string{"TestCancellationPropagates", "TestFirstErrorReturned", "TestAllWorkersExit", "TestParentCancellation", "TestSuccess"},
	}, nil
}
