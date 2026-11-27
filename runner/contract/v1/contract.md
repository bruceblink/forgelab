# Runner Contract v1

Runner 是一次性、无状态的实验执行进程。API 服务只提交受约束的执行请求，runner 返回结构化结果。

## 输入

每行一个 JSON 请求，例如：
{"run_id":"run-123","experiment":"go-errgroup-cancellation","revision":"v1","timeout_ms":60000}

字段约束：

- run_id 必须非空并作为幂等关联键。
- experiment 必须来自已发布的内容 registry，不能是任意路径。
- revision 必须是不可变版本。
- timeout_ms 由服务端限制在 1000 到 120000 毫秒。

## 输出

每行一个 JSON 事件：
{"run_id":"run-123","state":"queued|running|succeeded|failed|timeout|cancelled","message":"..."}

runner 不接收宿主机路径、Docker socket、凭据或任意环境变量。生产实现必须在 rootless container 或 microVM 中执行，并默认关闭网络。
