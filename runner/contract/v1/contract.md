# Runner Contract v1

Runner 是无状态的实验执行进程。API 服务只提交受约束的执行请求，Runner 返回 JSON Lines 事件。当前本地实现串行处理多个请求，不提供持久化队列或去重存储。

## 输入

每行一个 JSON 对象，例如：

```json
{"run_id":"run-123","experiment":"go-errgroup-cancellation","revision":"v1","timeout_ms":60000}
```

- `run_id` 必须非空（去除空白后）且不超过 128 字节，用作关联及上层幂等键；Runner 不负责持久化幂等性。
- `experiment` 与 `revision` 必须精确匹配已发布的固定 registry；当前仅 `go-errgroup-cancellation/v1`。不可由请求拼接路径、命令、参数、环境变量。
- `timeout_ms` 必须为整数，范围 1000–120000 毫秒（含边界）。
- 不接受未知字段、重复字段、null、非对象、尾随 JSON。输入行限制为 64 KiB（包含换行的扫描边界）；超限/输入 I/O 错误停止 Runner 并返回非零进程退出码。

## 事件和终态

每个有效且已接收的请求，依次发送 `queued`、`running`（进入执行阶段，包括 artifact 校验）和一个终态：

- `succeeded`：固定二进制摘要匹配，真实子进程退出码为 0，所有注册的测试均恰好出现一次 PASS，输出未截断。
- `failed`：请求无效、artifact 缺失/不匹配、进程启动失败、非零退出码、验收证据不完整或清理失败。
- `timeout`：执行阶段 deadline 先被观察到。
- `cancelled`：调用方取消（当前可信本地实现使用 SIGINT/SIGTERM）。

无效请求只产生一个 `failed` 事件，不产生 `queued` 或 `running`，不执行任何进程。输入无法解析时，关联键可能为空。状态事件通过 `run_id` 关联；已解析的 `experiment`、`revision` 也随事件返回。输出 I/O 错误停止 Runner，不能保证输出终态；调用方必须持续读取 stdout。

已接收请求的终态包含 `result`，例如（输出字段为真实测试日志，此处简化展示）：

```json
{"run_id":"run-123","experiment":"go-errgroup-cancellation","revision":"v1","state":"succeeded","message":"all registered acceptance checks passed","result":{"reason":"accepted","duration_ms":12,"exit_code":0,"artifact_sha256":"<64 hex characters>","checks":[{"name":"TestCancellationPropagates","state":"passed"},{"name":"TestFirstErrorReturned","state":"passed"},{"name":"TestAllWorkersExit","state":"passed"},{"name":"TestParentCancellation","state":"passed"},{"name":"TestSuccess","state":"passed"}],"output":"...","output_truncated":false}}
```

`reason` 是可机读原因，当前值为 `accepted`、`artifact_error`、`start_error`、`process_error`、`incomplete_acceptance`、`deadline_exceeded`、`cancelled`、`cleanup_error`。`duration_ms` 是执行阶段实际耗时（不含协议队列等待和 stdout 写入）；`exit_code` 在没有启动进程时为 null，Linux 信号退出为 -1。`artifact_sha256` 是校验通过的 artifact 摘要；未通过则省略。`checks` 状态为 `passed`、`failed`、`skipped`、`not_run` 或 `invalid`（重复结果）。`output` 是合并 stdout/stderr 的前 64 KiB 原始字节经 UTF-8 修复的日志；`output_truncated` 指示是否丢弃超限内容。截断或缺少验收证据不允许成功。

本地执行器使用固定的已审核测试程序，其测试日志为可信验收证据；不得将该解析机制作为不可信用户代码的认证机制。执行期通过 `context` 实施 deadline 与外部取消。若在检查终态前观察到取消或 deadline，则以该终态优先于正常进程结果；清理失败显式返回 `failed`。终态在直接子进程 Wait 和临时目录清理之后发送。

## 信任与隔离

Runner 不接收宿主机路径、Docker socket、凭据、任意代码或环境变量。本地模式仅用于可信发布 fixture，运行时无需编译或下载。生产实现必须在独立 rootless container 或 microVM 中执行，并默认关闭网络，限制文件系统访问、资源和进程数量；本地模式不能代替生产隔离。
