# ForgeLab

ForgeLab 是一个浏览器内运行的 Local-first 系统工程实验室。用户可以阅读实验、修改固定 Go module 中经授权的源码、在独立 Linux Guest 中编译和执行程序，并查看可复核的本地运行证据。

Unkernel 是唯一的实验执行引擎。ForgeLab 只发布静态 Web 资源，不部署 Go API、Node Runner、容器执行池、数据库、远程执行服务或 Wisp 代理。

## 目标架构概览

下图为统一 Runner v2 的目标，不代表现有运行时已经迁移。

```mermaid
flowchart LR
    U[研究者] --> B[Browser SPA<br/>实验 UI 与 Registry]
    S[Cloudflare Pages<br/>静态资源] --> B
    B --> H[Host Supervisor<br/>请求校验、deadline、取消]
    H --> W[Dedicated Web Worker<br/>每次运行独立]
    W --> K[Unkernel WASM<br/>Linux ARM64 Guest]
    K --> G[Guest 程序<br/>完整 Go Module compile/link/test]
    A[同源固定资源<br/>SDK、内核、manifest、Lab Pack] --> W
    B --> D[(IndexedDB)]
    X[不在范围<br/>API、Node Runner、数据库、远程执行] -.-> B
```

详细边界、运行时序列和发布流程见 [架构设计](docs/design.md)。Runner 的输入、事件、终态和结果字段见 [统一 Runner Contract](runner/contract/contract.md)。

## 当前状态与冻结边界

唯一活动路线见 [线性开发计划](DEVELOPMENT_PLAN.md)：先一次性完成 G0–G6 平台闭环与冻结，之后只增加或扩展实验。基础版本与预算见 [环境锁](runner/platform-environment.lock.json) 和 [冻结说明](docs/platform-environment.md)。不再维护平台功能扩张路线。

2026-12-09 核对参考主线 `4ebf1c065a986751ecbefa97037c34cd150b8613`，PR #35、#36、#38、#39、#40、#42 已合并，主线 CI 通过。G0 技术验收及负责人确认交接已完成；G1 数据契约已验收通过。当前进入 G2 来源与构建证据审计，已验证五个冻结 Stage 的原生参考测试与两份历史 WAL 复跑，仍有完整来源、许可、原始证据归档及 errgroup 输入迁移门禁。活动运行时仍为旧路径；G2–G6 尚未闭环，环境冻结不代表统一 Runner v2 已完成。详见 [G2 来源审计](docs/audits/g2-source-admission-20261209.md)。

SQLite 和 TCP/QUIC 研究原型及历史证据保留，不在平台冻结前扩展；未注册的原型不得冒充正式实验。现有源码分发、许可证、离线及真实权限门禁继续有效，不扩大公开分发。

## 专业工程工作台方向

下一阶段的页面以单个实验的完整闭环为中心，而不是课程目录。工作台将围绕以下区域组织信息：

- 左侧实验导航，用于选择实验、查看阶段和读取行为契约。
- 中央编辑区，用于查看或修改当前实验源码。
- 运行控制区，用于启动参考验收、编译测试、取消和重置。
- 右侧 Runtime Inspector，用于显示 Guest、Worker、编译和验收阶段。
- 下方输出区，用于查看合并日志、测试检查和结构化结果。

该布局保持浏览器本地执行边界。它不会引入远程执行接口或服务端任务队列。

## 本地开发

要求可信 Linux 构建主机、Go `1.27.4`、Node `24.22.3`、pnpm `12.24.0`、Python 3、`curl`、`sha256sum`。用户执行仍是 Unkernel，不是构建主机。构建前执行 `python3 scripts/check-platform-environment.py`，完整冻结版本与复跑方式见冻结说明。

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

历史生产部署记录见发布文档（不是本轮生产状态证明）；正式入口为 `https://lab.likanug.top`；历史记录中 Cloudflare 默认 Pages 域和预览子域受 Access 限制；当前策略需在合法发布验收时重新核对。生产登录代码接入 Keystone Phoenix `https://dash.likanug.top`，真实登录和权益验收仍待完成。Browser Runtime 的 pnpm 缺失及 Cloudflare 的 lockfile 解析故障均已修复。离线机制与源码候选不得作为生产发布审批的替代。

## 贡献流程

从最新 `main` 创建独立分支。完成真实浏览器验收后提交 PR，经过审阅和 CI 验收，再使用 Rebase and Merge 合并。不要直接修改 `main`，不要绕过 CI，不要重写历史。提交作者使用 GitHub noreply 邮箱。

统一 Go 工具链固定 `1.27.4`；语言级别来自各固定 module 的 go.mod。新版不维护旧协议兼容层。上面的本地构建命令仅对应当前尚未迁移的代码，迁移后按统一契约生成完整 Module 制品并重新验收。纯文档 PR 仍接受正常 CI 检查；不得触发生产部署。
