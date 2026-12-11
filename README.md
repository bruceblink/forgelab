# ForgeLab

ForgeLab 是一个浏览器内运行的 Local-first 系统工程实验室。用户可以阅读实验、修改固定 Go module 中经授权的源码、在独立 Linux Guest 中编译和执行程序，并查看可复核的本地运行证据。

Unkernel 是唯一的实验执行引擎。ForgeLab 只发布静态 Web 资源，不部署 Go API、Node Runner、容器执行池、数据库、远程执行服务或 Wisp 代理。

## Runner v2 目标架构

下图展示一次性平台闭环的目标设计，不代表当前运行时已经迁移。可信构建阶段与用户执行阶段严格隔离。Cloudflare Pages 只负责静态资源交付，Keystone Phoenix 只负责身份与权益；用户程序始终在浏览器内的 Unkernel Guest 执行。

![ForgeLab Runner v2 目标架构：固定源码与冻结工具链经 Module Builder 生成制品；浏览器通过 Host、Worker 和 Unkernel Guest 执行完整 Go Module，验证结果并保存本地历史。](docs/diagrams/runner-v2-target.png)

[查看 SVG 架构图源文件](docs/diagrams/runner-v2-target.svg) · [详细架构设计](docs/design.md) · [统一 Runner Contract](runner/contract/contract.md)

## 开发验收进度

截至 2026-12-10，G0 基础环境、G1 数据契约、G2 来源和依赖证据及 G3 通用 Module Builder 均已验收，当前进入 G4 统一 Runner v2。下图表示阶段验收状态，不是代码完成百分比。

![ForgeLab 开发验收进度：G0、G1、G2、G3 已验收，G4 进行中，G5、G6 待执行。](docs/diagrams/development-progress.png)

[查看 SVG 进度图源文件](docs/diagrams/development-progress.svg) · [唯一开发计划](DEVELOPMENT_PLAN.md)

- [x] **G0 — 基础环境冻结与责任交接。** 环境锁和 CI 通过，负责人确认 dot 接手；[Issue #41](https://github.com/bruceblink/forgelab/issues/41) 已关闭。
- [x] **G1 — 统一数据契约。** Manifest、Registry、制品、编译图和结构化结果校验组件完成独立验收；[PR #42](https://github.com/bruceblink/forgelab/pull/42) 已合并，[验收决议](https://github.com/bruceblink/forgelab/pull/42#issuecomment-7539985993) 已记录。
- [x] **G2 — 源码与依赖闭包。** Stage 01–05 固定来源、[逐文件清单与测试变体](docs/audits/g2-inventory-20261209/README.md)、原生参考测试及历史 WAL 复跑证据已取得；[errgroup 纯库输入候选](docs/audits/g2-errgroup-input-20261209.md) 已通过开发期参考；[独立真实多包样例](docs/audits/g2-real-module-20261209.md) 已通过原生参考及 ARM64 交叉编译；[两份历史 WAL 原始字节](docs/audits/g2-history-wal-20261209/README.md) 已留存并原生复验；[45 份原始日志](docs/audits/g2-retention-license-20261209.md) 已在授权环境私有持久化并核验，go-sqldb MIT 与 x/sync 固定许可来源已核对；[固定 Go ARM64 发行包和官方源码、notice 文件核查](docs/audits/g2-go-arm64-20261209.md) 已通过，[负责人许可决议及最终技术核查](docs/audits/g2-owner-license-policy-20261209.md) 已完成；[PR #43](https://github.com/bruceblink/forgelab/pull/43) 已验收并 Rebase 合并；主线复验通过。
- [x] **G3 — 通用 Module Builder。** [构建图阶段](docs/audits/g3-module-graph-20261209.md) 与 [完整制品阶段](docs/audits/g3-module-bundle-20261209.md) 已验收；四个固定输入实际 Bundle、Manifest、私有候选 Registry 均通过 G1 校验，35 个编译单元、11 个 AArch64 目标通过参考编译与链接；19 项构建图、13 项制品回归、独立冷缓存 24 对输出均通过。[PR #44](https://github.com/bruceblink/forgelab/pull/44) 已 Rebase 合并，主线复验通过。
- [ ] **G4 — 统一 Runner v2（进行中）。** [PR #47](https://github.com/bruceblink/forgelab/pull/47) 核心组件和 Python 3.14.11 迁移已验收合并；[PR #48](https://github.com/bruceblink/forgelab/pull/48) 产品、静态构建、离线缓存及[实际工作区和资源闭合](docs/audits/g4-workspace-closure-20261211.md) 已完成本地验证，待最新提交完整 CI、普通审查和合并。G4 正式验收由 [Issue #46](https://github.com/bruceblink/forgelab/issues/46) 跟踪。
- [ ] **G5 — 真实 Guest 验收。** 按 errgroup、独立多包样例、Stage 01、Stage 05 的顺序验证。
- [ ] **G6 — 平台核心冻结。** 完成旧执行路径退役、版本隔离、资源与发布门禁验收。

G3 验收主线：[`2e9a235c6e629bb31d021bb9c9f2002079996562`](https://github.com/bruceblink/forgelab/commit/2e9a235c6e629bb31d021bb9c9f2002079996562)；[主线 CI](https://github.com/bruceblink/forgelab/actions/runs/48459771941) 与 [Browser Runtime CI](https://github.com/bruceblink/forgelab/actions/runs/48459771961) 已通过。G3 [最终验收决议](https://github.com/bruceblink/forgelab/pull/44#issuecomment-7573255604) 与 [冷缓存复验](https://github.com/bruceblink/forgelab/pull/44#issuecomment-7553673465) 可独立复核。

## 冻结边界

基础环境状态为 ENVIRONMENT_PINNED；平台核心 CORE_FROZEN 尚未完成。版本及资源预算以 [环境锁](runner/platform-environment.lock.json) 和 [冻结说明](docs/platform-environment.md) 为准。唯一活动路线是按 G0–G6 顺序完成平台验收，之后只增加或扩展实验。

当前 G4 产品迁移候选已切换为统一 Runner v2 Web 入口、固定 Module Bundle 与唯一 Worker，移除活动旧执行路径；本地产品与离线测试已有真实证据，尚待远端验收。G4 整体尚未验收。按 2026-12-10 负责人新决议，当前主线开发会话负责实施、测试、验收、审查及合并，dot 为协同开发者，不再等待独占写入者回执；保留唯一 Runner、WIP=1 集成主题及冲突协调。详见 [现行研发责任](DEVELOPMENT_PLAN.md#5-交付与状态纪律)。SQLite 和 TCP/QUIC 研究原型及历史证据保留，未经注册与验收的原型不视为正式实验；离线、实际权限及技术门禁继续有效；开源许可与对应源码分发法律风险按负责人决议记录。

## 专业工程工作台方向

下一阶段的页面以单个实验的完整闭环为中心，而不是课程目录。工作台将围绕以下区域组织信息：

- 左侧实验导航，用于选择实验、查看阶段和读取行为契约。
- 中央编辑区，用于查看或修改当前实验源码。
- 运行控制区，用于启动参考验收、编译测试、取消和重置。
- 右侧 Runtime Inspector，用于显示 Guest、Worker、编译和验收阶段。
- 下方输出区，用于查看合并日志、测试检查和结构化结果。

该布局保持浏览器本地执行边界。它不会引入远程执行接口或服务端任务队列。

## 本地开发

要求可信 Linux 构建主机、Go `1.27.4`、Node `24.22.3`、pnpm `12.24.0`、Python `3.14.11`、`curl`、`sha256sum`。用户执行仍是 Unkernel，不是构建主机。构建前执行 `python3 scripts/check-platform-environment.py`，完整冻结版本与复跑方式见冻结说明。

```sh
bash scripts/build-browser-assets.sh
cd web
corepack pnpm@12.24.0 install --frozen-lockfile
pnpm test
pnpm run build
pnpm exec playwright install chromium
pnpm run test:browser
pnpm run dev
```

唯一构建脚本核对 Unkernel 发行包、全部 SDK 文件、内核、Go ARM64 工具链和 x/sync ZIP 摘要；通过通用 Module Builder 生成固定 errgroup/v2 候选，核对生成的 Registry 与编译期绑定，保留上游原始 notices。Vite 构建后对真实静态文件及完整 Bundle 再验证。静态候选只包含 `web/dist`，不包含旧预编译实验二进制、旧 Go Lab 资源或负向测试制品。浏览器需要支持 JSPI。构建约束和发布检查见 [Cloudflare 静态托管](docs/cloudflare.md)。

历史生产部署记录见发布文档（不是本轮生产状态证明）；正式入口为 `https://lab.likanug.top`；历史记录中 Cloudflare 默认 Pages 域和预览子域受 Access 限制；当前策略需在合法发布验收时重新核对。生产登录代码接入 Keystone Phoenix `https://dash.likanug.top`，真实登录和权益验收仍待完成。Browser Runtime 的 pnpm 缺失及 Cloudflare 的 lockfile 解析故障均已修复。离线机制与源码候选不得作为生产发布审批的替代。

## 贡献流程

从最新 `main` 创建独立分支。完成真实浏览器验收后提交 PR，经过审阅和 CI 验收，再使用 Rebase and Merge 合并。不要直接修改 `main`，不要绕过 CI，不要重写历史。提交作者使用 GitHub noreply 邮箱。

统一 Go 工具链固定 `1.27.4`；语言级别来自各固定 module 的 go.mod。新版不维护旧协议兼容层。上面的命令对应 G4 v2 本地参考构建；完整产品、离线、生命周期与阶段验收须以精确提交的 CI 和审查为准。纯文档 PR 仍接受正常 CI 检查；不得触发生产部署。

## 开源许可证

ForgeLab 自有源码采用项目负责人明确声明的 GNU GPL v3 与 GNU AGPL v3 许可证体系。具体文件/模块适用范围、双许可表达式及 later 版本授权尚未明确，不擅自扩展。go-sqldb、Unkernel、Go 工具链及其他第三方代码保留各自许可证与原始声明。详见 [许可来源与技术验收决议](docs/audits/g2-owner-license-policy-20261209.md)。
