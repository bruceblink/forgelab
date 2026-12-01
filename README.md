# ForgeLab

ForgeLab 是一个浏览器内运行的 Local-first 系统工程实验室。用户可以阅读实验、修改受限的 Go 源码、在独立 Linux Guest 中编译和执行程序，并查看可复核的本地运行证据。

Unkernel 是唯一的实验执行引擎。ForgeLab 只发布静态 Web 资源，不部署 Go API、Node Runner、容器执行池、数据库、远程执行服务或 Wisp 代理。

## 架构概览

```mermaid
flowchart LR
    U[研究者] --> B[Browser SPA<br/>实验 UI 与 Registry]
    S[Cloudflare Pages<br/>静态资源] --> B
    B --> H[Host Supervisor<br/>请求校验、deadline、取消]
    H --> W[Dedicated Web Worker<br/>每次运行独立]
    W --> K[Unkernel WASM<br/>Linux ARM64 Guest]
    K --> G[Guest 程序<br/>固定实验或 Go 编译结果]
    A[同源固定资源<br/>SDK、内核、manifest、Lab Pack] --> W
    B --> D[(IndexedDB)]
    X[不在范围<br/>API、Node Runner、数据库、远程执行] -.-> B
```

详细边界、运行时序列和发布流程见 [架构设计](docs/design.md)。Runner 的输入、事件、终态和结果字段见 [Runner Contract v1](runner/contract/v1/contract.md)。

## 当前状态

状态快照：2026-12-01。已合并的 `main` 为 `8089652`；当前生产部署仍为 `a1d1d08`；Unkernel 0.3.0 已合并但尚未部署；F3.4–F3.7 在 [草稿 PR #12](https://github.com/bruceblink/forgelab/pull/12) 的 `preview/initial` 分支验收。Unkernel 固定为 `v0.3.0-261129-61519ce`，构建和 Guest 工具链固定为 Go `1.27.4`，ForgeLab 包管理器固定为 pnpm `12.24.0`。详细阶段状态以 [开发计划](DEVELOPMENT_PLAN.md) 为准。仓库现为 Public；已验证固定生产提交的匿名源码获取。仓库级许可证尚未明确，第三方完整对应源码发布仍待审核。

- P0 浏览器内固定实验、真实 Guest 退出、验收检查、负向控制和输出限制已完成。
- P1a 已移除旧 API 与 Native Runner。
- P1b 已完成运行中取消、超时、Worker 重建、资源损坏和日志溢出处理。
- P1c 已生成正向静态发布包和逐文件摘要。
- P2 已支持在 Guest 内编译、链接和测试受限的单文件 Go 实验。
- P3 已完成 IndexedDB 本地持久化、版本绑定、导入导出、重置和存储错误提示。
- P4：F3.1–F3.3 已合并并通过真实隔离浏览器验收；F3.4 的受保护 Pages 预览已构建成功，真实预览浏览器验收受 Access 限制。F3.5 已完成部分源码审计和许可证声明生成；F3.6 已验证独立源码候选分发包；F3.7 已完成 Guest initramfs 与 virgl 字节级重建、Naga 离线重编译和发布预检（BLOCKED）。对应源码闭包、持久分发和真实鉴权仍未完成，生产离线模式未启用。
- P4a 已接入 Keystone Phoenix session bridge、能力接口和管理员页面门控，生产登录复核和付费权益同步待完成。
- P5 计划增加 Zig、Rust 和更多 Linux 系统工程实验。

浏览器结果用于本地学习和复盘。结果不能作为可信服务端证明。现有公开生产站点也需要完成 Unkernel 及随包组件的许可证和对应源码审核；在此之前不得扩大公开分发或宣称合规。见 [源码分发](docs/source-distribution.md)。

## 专业工程工作台方向

下一阶段的页面以单个实验的完整闭环为中心，而不是课程目录。工作台将围绕以下区域组织信息：

- 左侧实验导航，用于选择实验、查看阶段和读取行为契约。
- 中央编辑区，用于查看或修改当前实验源码。
- 运行控制区，用于启动参考验收、编译测试、取消和重置。
- 右侧 Runtime Inspector，用于显示 Guest、Worker、编译和验收阶段。
- 下方输出区，用于查看合并日志、测试检查和结构化结果。

该布局保持浏览器本地执行边界。它不会引入远程执行接口或服务端任务队列。

## 本地开发

要求 Linux 构建环境、Go `1.27.4`、Node `24`、`curl`、`sha256sum`，以及能够下载固定摘要的 Unkernel 发布包。

```sh
bash scripts/build-browser-assets.sh
bash scripts/build-go-lab.sh
cd web
corepack pnpm@12.24.0 install --frozen-lockfile
pnpm test
pnpm run build
bash ../scripts/build-lifecycle-fixtures.sh
pnpm exec playwright install chromium
pnpm run test:browser
pnpm run dev
```

构建脚本会核对 Unkernel 发布包、内核和 Go 工具链摘要。静态发布只包含 `web/dist`，不包含负向测试资源。浏览器需要支持 JSPI。构建约束和发布检查见 [Cloudflare 静态托管](docs/cloudflare.md)。

当前生产部署为 `a1d1d08`，正式入口为 `https://lab.likanug.top`；Cloudflare 默认 Pages 域和所有预览子域均由 Access 拒绝所有访问。生产登录代码接入 Keystone Phoenix `https://dash.likanug.top`，真实登录和权益验收仍待完成。Browser Runtime 的 pnpm 缺失及 Cloudflare 的 lockfile 解析故障均已修复。离线机制与源码候选不得作为生产发布审批的替代。

## 贡献流程

从最新 `main` 创建独立分支。完成真实浏览器验收后提交 PR，经过审阅和 CI 验收，再使用 Rebase and Merge 合并。不要直接修改 `main`，不要绕过 CI，不要重写历史。提交作者使用 GitHub noreply 邮箱。

Go Lab 与参考 fixture 的构建工具链统一固定 Go `1.27.4`。现有实验 v1 的 `go.mod` 语言版本和 Guest `-lang=go1.22` 保持不变，以维持已发布行为契约。
