# 行为契约 v1

输入：一个任务列表，每个任务接收 context.Context。

要求：

- 任一任务返回错误后，取消同组 context。
- 返回首个可观察错误。
- 已取消任务返回 context.Canceled 或及时结束。
- 调用方负责等待所有任务退出。
- 不允许使用全局变量、后台无限 goroutine 或 sleep 作为同步机制。

验收重点：TestCancellationPropagates、TestFirstErrorReturned、TestAllWorkersExit。
