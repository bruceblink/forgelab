# errgroup 实验行为契约

本文仅定义实验业务行为，不定义 Runner 请求或执行协议。执行遵循 [统一 Runner Contract](../../runner/contract/contract.md)；历史版本由 Git 记录。

输入：一个任务列表，每个任务接收 context.Context。

要求：

- 任一任务返回错误后，取消同组 context。
- 返回首个可观察错误。
- 已取消任务返回 context.Canceled 或及时结束。
- 调用方负责等待所有任务退出。
- 不允许使用全局变量、后台无限 goroutine 或 sleep 作为同步机制。

验收重点：TestCancellationPropagates、TestFirstErrorReturned、TestAllWorkersExit。

完整注册验收还包括 TestParentCancellation、TestSuccess。迁移时保持原始测试闭包及行为，不用旧固定二进制代替真实 Module 编译。
