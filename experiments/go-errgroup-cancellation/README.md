# 实验 001：取消传播与 goroutine 泄漏

目标：在一个包含并发任务的服务中，观察错误发生后取消信号是否传播到所有任务，并确认受控 worker 是否全部退出。

## 学习结果

- 解释 errgroup.WithContext 如何把首个错误传播给同组任务。
- 识别只等待任务结束、却不传播取消信号或吞掉错误的故障模式。
- 用确定性测试验证取消、首个错误和资源回收，而不是只依赖 race detector 或全局 goroutine 数量。

`starter/` 保留故障实现：它等待所有任务，但丢弃错误，且未建立同组错误触发的取消 context。当其他任务等待取消时，它可能一直阻塞；这不等同于已经证明请求返回后存在泄漏。`solution/` 保留 errgroup 参考实现。

在本实验目录执行（Go 1.27.4，项目发布与 CI 固定工具链；原始 module 语言级别以 go.mod 为准）：

```sh
go test -mod=vendor ./...
go test -mod=vendor -race -count=100 ./solution
```

以下命令使用相同的 5 项行为验收测试验证故障实现，**预期失败**（前四项失败、正常完成场景通过）。普通 `go test ./...` 不执行这个故意失败的负向对照。

```sh
go test -mod=vendor -tags=negative_control -v ./starter
```

验收测试通过 Channel 握手与本地原子计数同步 worker，watchdog 只用于失败边界。具体名称：`TestCancellationPropagates`、`TestFirstErrorReturned`、`TestAllWorkersExit`、`TestParentCancellation`、`TestSuccess`。

真实浏览器执行见 [开发计划](../../DEVELOPMENT_PLAN.md) 与 [统一 Runner Contract](../../runner/contract/contract.md)。旧固定二进制与单文件编译是历史实现，须迁移为完整 Module 管线并重新验收；starter/solution 的教学行为与五项测试保留，不保留旧运行路径。上述原生 Go 命令用于开发期对照，不作为 ForgeLab 用户执行后端。
