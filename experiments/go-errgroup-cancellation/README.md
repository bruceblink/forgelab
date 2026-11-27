# 实验 001：取消传播与 goroutine 泄漏

目标：在一个包含并发任务的服务中，观察错误发生后取消信号是否传播到所有任务，并用指标确认 goroutine 是否回收。

## 学习结果

- 解释 errgroup.WithContext 如何把首个错误传播给同组任务。
- 识别只等待任务结束、却没有向下游传递 context.Context 的泄漏模式。
- 用确定性测试验证取消、错误聚合和资源回收，而不是只依赖 race detector。

运行：先阅读 problem.md 和 contract.md，再执行 go test ./...。
starter/ 保留故障实现，solution/ 提供参考实现。平台 runner 尚未执行任意用户代码。
