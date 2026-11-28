# 项目结构

- `web/`：唯一的用户应用与浏览器 Runtime。
- `experiments/`：实验源码、行为契约、测试与 vendor 依赖。
- `runner/contract/v1/`：独立于宿主实现的请求与结果契约。
- `scripts/`：构建固定的 ARM64 fixture 和静态分发资源。
- `.github/workflows/`：开发期原生对照及真实 Chromium 验收。
- `docs/`：架构与开发、发布约束。

不部署 Go API、Native Runner、容器执行池、数据库或网络代理。
