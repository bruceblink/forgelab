# Runner Contract v1

Runner 是浏览器中的无状态实验执行接口。当前实现使用结构化对象与专用 Web Worker，而非服务端进程或 JSONL 管道；保留 v1 请求、事件和验收语义。一项运行拥有一个 Worker，页面只允许一项活动运行，不提供持久化队列或去重存储。

## 输入

一个请求对象，例如：

```json
{"run_id":"run-123","experiment":"go-errgroup-cancellation","revision":"v1","timeout_ms":60000}
```

- `run_id` 必须非空（去除空白后）且不超过 128 字节，用作关联及上层幂等键；Runner 不负责持久化幂等性。
- `experiment` 与 `revision` 必须精确匹配已发布的固定 registry；当前仅 `go-errgroup-cancellation/v1`。不可由请求拼接路径、命令、参数、环境变量。
- `timeout_ms` 必须为整数，范围 1000–120000 毫秒（含边界）。
- 浏览器接口拒绝未知字段、null、非对象以及非法字段值。原 JSONL 的重复键、尾随 JSON、输入行长度及流 I/O 规则只适用于历史传输层；当前接口不接收原始 JSONL。

## 事件和终态

每个有效且已接收的请求，依次发送 `queued`、`running`（进入执行阶段，包括 artifact 校验）和一个终态：

- `succeeded`：固定二进制摘要匹配，真实子进程退出码为 0，所有注册的测试均恰好出现一次 PASS，输出未截断。
- `failed`：请求无效、artifact 缺失/不匹配、进程启动失败、非零退出码、验收证据不完整或清理失败。
- `timeout`：执行阶段 deadline 先被观察到。
- `cancelled`：调用方通过 AbortSignal 取消。

无效请求只产生一个 `failed` 事件，不产生 `queued` 或 `running`，不执行任何进程。输入无法解析时，关联键可能为空。状态事件通过 `run_id` 关联；已解析的 `experiment`、`revision` 也随事件返回。Worker 错误或丢失结果不能产生成功；关闭页面时不保证结果继续交付。

已接收请求的终态包含 `result`，例如（输出字段为真实测试日志，此处简化展示）：

```json
{"run_id":"run-123","experiment":"go-errgroup-cancellation","revision":"v1","state":"succeeded","message":"all registered acceptance checks passed","result":{"reason":"accepted","duration_ms":12,"exit_code":0,"artifact_sha256":"<64 hex characters>","checks":[{"name":"TestCancellationPropagates","state":"passed"},{"name":"TestFirstErrorReturned","state":"passed"},{"name":"TestAllWorkersExit","state":"passed"},{"name":"TestParentCancellation","state":"passed"},{"name":"TestSuccess","state":"passed"}],"output":"...","output_truncated":false}}
```

`reason` 是可机读原因，当前值为 `accepted`、`artifact_error`、`start_error`、`process_error`、`incomplete_acceptance`、`deadline_exceeded`、`cancelled`、`cleanup_error`。`duration_ms` 是宿主观测的执行阶段耗时（包含资源加载和 Guest 启动，不包含进入 running 之前的时间）；`exit_code` 在没有启动进程时为 null，Linux 信号退出为 -1。`artifact_sha256` 是校验通过的 artifact 摘要；未通过则省略。`checks` 状态为 `passed`、`failed`、`skipped`、`not_run` 或 `invalid`（重复结果）。`output` 是合并 stdout/stderr 的前 64 KiB 原始字节经 UTF-8 修复的日志；`output_truncated` 指示是否丢弃超限内容。截断或缺少验收证据不允许成功。

浏览器运行固定的已审核测试程序，测试日志是本地学习证据，不是可信服务端认证。宿主以单调时钟、AbortSignal 和 Worker 终止实施 deadline/cancel；在观察结果前检查取消或 deadline，优先于正常结果。正常终态要求先完成 Guest stop，再调用 Worker terminate。异常终态调用 Worker terminate 后交付，不保证 Guest 正常关机。浏览器没有 Worker join API，不宣称已测得所有 OS 资源回收；后台页面节流影响时间精度。清理调用失败显式返回 failed。

## 信任与隔离

Runner 不接收宿主机路径、凭据、任意命令或环境变量。当前仅运行固定发布 fixture：同源加载与 SHA-256 校验、无 Guest 外部网络、一次性内存文件系统、256 MiB Guest 预算、单 vCPU。WebAssembly 和 Worker 不等于经过认证的生产多租户沙箱；结果由用户设备控制，不用于服务端可信证明。ForgeLab 不部署服务端 Runner。

## P2 本地编辑扩展

固定 v1 请求保持不变；独立 Worker 消息可携带 `{request, source}`，source 是旧版最多 64 KiB 的单个 Go 文件，仅用于兼容的本地练习；DBL-1 完整 module 请求使用固定 module manifest，不接受任意宿主目录或动态依赖。新增 `compile_error` 原因，表示测试程序未成功生成，exit_code 为 null；`source_sha256` 标识被编译的源码，`artifact_sha256` 标识 Guest 实际生成的测试二进制。测试结果不是可信服务端证明。既有终态、输出限制、取消、超时和 Worker 清理规则不变。编译与链接在 Guest 执行，预编译依赖是静态构建资源；不提供任意宿主命令、外网或全模块下载。
