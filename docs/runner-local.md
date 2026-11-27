# 可信本地 Runner v1 验收

## 范围与前提

本阶段只运行 ForgeLab 随仓库发布的 `go-errgroup-cancellation/v1` 参考实现验收测试。支持 Linux，要求 Go 1.22+、`sha256sum`；完整验收另需 Python 3 和支持 Go race detector 的 C 编译器。`runner/stub` 路径保留以兼容已有模块，实际执行已不再是 stub。

本地执行信任工作树、构建工具、Runner 安装目录、当前用户和操作系统。不得使用不受信任的工作树构建 Runner，也不得把本地 Runner 当成多租户安全沙箱。运行时不调用 `go run`、`go test`、Shell、Docker 或网络下载。

## 构建与运行

在仓库根目录执行：

```sh
runner=$(./runner/stub/build-local.sh)
printf '%s\n' '{"run_id":"r1","experiment":"go-errgroup-cancellation","revision":"v1","timeout_ms":60000}' | "$runner"
```

构建脚本在私有临时目录生成 Runner 和固定的 Go 测试二进制，将 SHA-256 摘要写入 Runner。无需下载 Go 依赖：实验模块固定并 vendor `golang.org/x/sync v0.7.0`。该版本来自 Go 1.23.2 工具链随附的上游 vendor 源码和 go.sum，包含原始 LICENSE/PATENTS；选择该版本是为了在当前断网环境复现实验，不代表它是最新版本或经过完整安全审计。

预期事件序列为 `queued -> running -> succeeded`。最后一个事件必须具有退出码 0、所有 5 项测试的 `passed` 状态、artifact SHA-256 和实际测试输出。`go run .` 没有构建期摘要，将 fail closed，不再产生模拟成功。不要替换已发布的 v1 内容；变更实验实现或验收契约时新增 revision 及 registry 项。

使用结束后删除构建脚本产生的临时 bundle（只删除 `dirname "$runner"` 指向的该次构建目录）。Runner 每次执行自己的临时工作目录会在终态前清理。

## 自动化验收

```sh
./runner/stub/verify-local.sh
```

执行内容：

1. solution 的 5 项测试开启 race detector 重复 100 次；starter 正常情况下只编译、不执行故意失败的测试。
2. Runner 的协议、registry、证据完整性、输出限制、超时、取消及子进程回收测试；两个模块运行 `go vet`。
3. 构建正式本地 bundle，真实执行 solution，验证 JSONL 状态与 5 项验收证据，拒绝错误版本、未知实验、非法字段、非法超时、被修改和缺失的二进制。
4. 仅在测试脚本的临时目录中，用同一验收测试构建 starter 负向对照 bundle。验证真实失败、1000 ms deadline、SIGTERM 取消及直接子进程已经回收。负向 bundle 不得安装、发布或用于服务。

取消方式：向本地 Runner 发送 SIGINT 或 SIGTERM。它取消当前运行，停止接收后续请求，并等待直接子进程退出后发出终态。EOF 仅表示没有更多输入，不取消已接收的请求。调用方应持续消费输出，并等待终态与 Runner 退出；SIGKILL 无法保证终态或清理。超时是执行阶段 deadline，不是硬实时承诺；进程退出与管道回收可能带来额外延迟。

## 生产边界

本地 Runner 以当前用户权限执行；进程组、最小环境变量、输出上限、固定 artifact 和私有工作目录是执行约束，不是隔离边界。取消/超时时向 Linux 子进程组发 SIGKILL，再 Wait 回收直接子进程。当前受信任的实验不会派生子进程。不能保证回收任意逃离进程组的后代、限制宿主文件读取、禁止网络、限制 CPU/内存或防御恶意代码。不得直接对外暴露本地 Runner。

生产 worker 需单独实现 rootless container 或 microVM、无网络默认策略、只读镜像、受限临时盘、非特权 UID、禁止宿主凭据及挂载、CPU/内存/PID/磁盘限额、整组进程回收和独立的任务生命周期监督。验证这些控制之前，不开放用户代码运行。
