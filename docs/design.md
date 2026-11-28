# ForgeLab 架构 v0.2（固定 fixture 已验证）

## 产品边界

面向已有编程经验的系统工程研究者。实验是问题、行为契约、代码、测试和复盘，不是视频课程。当前只运行固定 Go errgroup 参考实现。后续支持在 Guest 内修改、编译、执行；不构建服务端多租户平台，不把客户端结果当可信认证。

## 运行架构

静态托管 → Browser SPA → Experiment Registry → Host Supervisor → Dedicated Web Worker → Unkernel（base Linux ARM64）→ 固定实验。用户侧无 Native/Container fallback。每次运行新建 Worker，正常先停止 Guest 再终止 Worker，异常直接终止 Worker。旧 Go API 和 Native Runner 已从工作树清理，历史实现保留在 Git 历史。保留 v1 请求、终态及结果字段语义；浏览器传递结构化事件而非 stdout JSONL。没有持久任务队列，关闭页面任务中止。Guest 网络未配置，不挂载主机目录、不传入凭据或宿主执行回调。

## 资源与信任

构建阶段从固定 GitHub Release 获取 SDK，核对包与内核 SHA-256；Go vendor 依赖离线交叉编译 ARM64 fixture，生成同源 manifest。浏览器核验实际 bytes，Guest 从只读 9p 复制后再次校验。主线程监督 1–120 秒 deadline；后台节流不是硬实时；64 KiB 原始合并日志，截断不能成功。客户端可信边界限于本地学习；WebAssembly 与 Worker 不自动等同于生产沙箱。256 MiB 为 Guest 预算而非宿主总 RSS。

## 生命周期

queued → running → succeeded / failed / timeout / cancelled；invalid request 仅 failed。退出码为 0、五项通过且恰好一次、摘要有效、日志未截断和 Guest 停止均是成功前提。异常销毁 Worker，不将丢失出口视为通过。协议见 runner/contract/v1/contract.md；固定 fixture 的基础行为已由 PR #2 的 Chromium CI 证明；运行中超时、资源回收和编辑编译仍需扩展验证。

## 数据与发布

P0 无数据库。P3 IndexedDB 保存实验版本、源码、结果和笔记，提供导入导出。P4 离线缓存和版本协商。Cloudflare 只服务静态文件；同源 SDK、Wasm 和 fixture，_headers 配置跨源隔离。不得把 Wisp/R2/付费计算提前纳入。当前发布前置条件见 DEVELOPMENT_PLAN.md。
