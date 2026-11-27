package main

import (
 "context"
 "sync"
)

func run(ctx context.Context, tasks []func(context.Context) error) error {
 var wg sync.WaitGroup
 for _, task := range tasks {
  wg.Add(1)
  go func(task func(context.Context) error) {
   defer wg.Done()
   _ = task(ctx)
  }(task)
 }
 wg.Wait()
 return nil
}
