package main

import (
 "context"
 "golang.org/x/sync/errgroup"
)

func run(ctx context.Context, tasks []func(context.Context) error) error {
 group, groupCtx := errgroup.WithContext(ctx)
 for _, task := range tasks {
  task := task
  group.Go(func() error { return task(groupCtx) })
 }
 return group.Wait()
}
