# ForgeLab

ForgeLab 是一个浏览器内运行的 Local-first 系统工程实验室。用户可以阅读实验、修改固定 Go module 中经授权的源码、在独立 Linux Guest 中编译和执行程序，并查看可复核的本地运行证据。

Unkernel 是唯一的实验执行引擎。ForgeLab 只发布静态 Web 资源，不部署 Go API、Node Runner、容器执行池、数据库、远程执行服务或 Wisp 代理。

## Runner v2 架构

下图为一次性平台闭环的目标设计；G4 Runner v2 已完成技术验收，G5 已完成技术退出，G6 与实际生产迁移尚未完成。可信构建阶段与用户执行阶段严格隔离。Cloudflare Pages 只负责静态资源交付，Keystone Phoenix 只负责身份与权益；用户程序始终在浏览器内的 Unkernel Guest 执行。

![ForgeLab Runner v2 目标架构：固定源码与冻结工具链经 Module Builder 生成制品；浏览器通过 Host、Worker 和 Unkernel Guest 执行完整 Go Module，验证结果并保存本地历史。](docs/diagrams/runner-v2-target.png)

[查看 SVG 架构图源文件](docs/diagrams/runner-v2-target.svg) · [详细架构设计](docs/design.md) · [统一 Runner Contract](runner/contract/contract.md)

## 开发验收进度

截至 2026-12-25 本次更新的主线基线（`75c673d5b102ace0d7e8ac080df86e9d5f81ccf4`，Tree `9a4bac3249cbd789b4367a329ca0284944162013`），G0–G5 已验收，G6 进行中。以下状态为阶段验收事实，不是完成百分比。以 [唯一开发计划](DEVELOPMENT_PLAN.md) 和正式退出回执为准；旧进度图保留为历史资料，不再作为现行进度展示。

- [x] **G0 — 基础环境冻结与责任交接。** 环境锁和 CI 通过，负责人确认 dot 接手；[Issue #41](https://github.com/bruceblink/forgelab/issues/41) 已关闭。
- [x] **G1 — 统一数据契约。** Manifest、Registry、制品、编译图和结构化结果校验组件完成独立验收；[PR #42](https://github.com/bruceblink/forgelab/pull/42) 已合并，[验收决议](https://github.com/bruceblink/forgelab/pull/42#issuecomment-7539985993) 已记录。
- [x] **G2 — 源码与依赖闭包。** Stage 01–05 固定来源、[逐文件清单与测试变体](docs/audits/g2-inventory-20261209/README.md)、原生参考测试及历史 WAL 复跑证据已取得；[errgroup 纯库输入候选](docs/audits/g2-errgroup-input-20261209.md) 已通过开发期参考；[独立真实多包样例](docs/audits/g2-real-module-20261209.md) 已通过原生参考及 ARM64 交叉编译；[两份历史 WAL 原始字节](docs/audits/g2-history-wal-20261209/README.md) 已留存并原生复验；[45 份原始日志](docs/audits/g2-retention-license-20261209.md) 已在授权环境私有持久化并核验，go-sqldb MIT 与 x/sync 固定许可来源已核对；[固定 Go ARM64 发行包和官方源码、notice 文件核查](docs/audits/g2-go-arm64-20261209.md) 已通过，[负责人许可决议及最终技术核查](docs/audits/g2-owner-license-policy-20261209.md) 已完成；[PR #43](https://github.com/bruceblink/forgelab/pull/43) 已验收并 Rebase 合并；主线复验通过。
- [x] **G3 — 通用 Module Builder。** [构建图阶段](docs/audits/g3-module-graph-20261209.md) 与 [完整制品阶段](docs/audits/g3-module-bundle-20261209.md) 已验收；四个固定输入实际 Bundle、Manifest、私有候选 Registry 均通过 G1 校验，35 个编译单元、11 个 AArch64 目标通过参考编译与链接；19 项构建图、13 项制品回归、独立冷缓存 24 对输出均通过。[PR #44](https://github.com/bruceblink/forgelab/pull/44) 已 Rebase 合并，主线复验通过。
- [x] **G4 — 统一 Runner v2。** [G4 退出验收](docs/audits/g4-exit-acceptance-20261211.md)、[PR #54](https://github.com/bruceblink/forgelab/pull/54#issuecomment-7625502081) 和 [Issue #46](https://github.com/bruceblink/forgelab/issues/46#issuecomment-7625513822) 已完成，技术退出 PASS。
- [x] **G5 — 真实 Guest 验收。** errgroup、独立固定多包、Stage 01 与 Stage 05 四个正式开发主线实验均通过；[PR #66 准确主线退出回执](https://github.com/bruceblink/forgelab/pull/66#issuecomment-7668655191) 确认正向 33/33、负向 17/17、原 Guest 19/19、Stage 05 Guest 5/5、四实验真实离线及生命周期矩阵通过。G5 技术退出 PASS。
- [ ] **G6 — 平台核心冻结（进行中）。** G6 声明式选择、inventory/依赖/notices/源码索引与独立 Git 对象来源证明增量均已合并；[PR #75](https://github.com/bruceblink/forgelab/pull/75) 准确主线完整门禁通过。剩余门槛是一个独立新 module 的完整来源至真实 Guest 验收、跨版本隔离、核心文件摘要与变更范围门禁，以及准确提交的发布门禁和最终全量验收。尚未 CORE_FROZEN，B 阶段仍暂停。

G3 验收主线：[`2e9a235c6e629bb31d021bb9c9f2002079996562`](https://github.com/bruceblink/forgelab/commit/2e9a235c6e629bb31d021bb9c9f2002079996562)；[主线 CI](https://github.com/bruceblink/forgelab/actions/runs/48459771941) 与 [Browser Runtime CI](https://github.com/bruceblink/forgelab/actions/runs/48459771961) 已通过。G3 [最终验收决议](https://github.com/bruceblink/forgelab/pull/44#issuecomment-7573255604) 与 [冷缓存复验](https://github.com/bruceblink/forgelab/pull/44#issuecomment-7553673465) 可独立复核。

## 冻结边界

基础环境状态为 ENVIRONMENT_PINNED；平台核心 CORE_FROZEN 尚未完成。版本及资源预算以 [环境锁](runner/platform-environment.lock.json) 和 [冻结说明](docs/platform-environment.md) 为准。唯一活动路线是按 G0–G6 顺序完成平台验收，之后只增加或扩展实验。

当前正式开发主线采用统一 Runner v2 Web 入口、固定 Module Bundle 与唯一 Worker；实际产品、离线及 Guest 验收已按 G4/G5 各阶段记录，G5 已退出，G6 尚未完成。按 2026-12-10 负责人决议，当前主线开发会话组织实施、测试、验收、审查及合并，dot 为协同开发者；保留唯一 Runner、WIP=1 集成主题及冲突协调。详见 [现行研发责任](DEVELOPMENT_PLAN.md#5-交付与状态纪律)。SQLite 和 TCP/QUIC 研究原型及历史证据保留，未经注册与验收的原型不视为正式实验；离线、实际权限及技术门禁继续有效；开源许可与对应源码分发法律风险按负责人决议记录。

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
corepack pnpm@12.24.0 test
corepack pnpm@12.24.0 run build
corepack pnpm@12.24.0 exec playwright install chromium
corepack pnpm@12.24.0 run test:browser
corepack pnpm@12.24.0 run dev
```

唯一构建脚本核对 Unkernel 发行包、全部 SDK 文件、内核、Go ARM64 工具链和 x/sync ZIP 摘要；通过通用 Module Builder 生成已审核候选，核对完整已审核声明选择与编译期 Registry 绑定（已验收的 errgroup、独立固定多包、Stage 01、Stage 05，以及本增量 sample-summary v2 候选），保留上游原始 notices。Vite 构建后对真实静态文件及完整 Bundle 再验证。静态候选只包含 `web/dist`，不包含旧预编译实验二进制、旧 Go Lab 资源或负向测试制品。浏览器需要支持 JSPI。构建约束和发布检查见 [Cloudflare 静态托管](docs/cloudflare.md)。

正式入口为 `https://lab.likanug.top`；2026-12-13 只读核查的 Pages 生产部署仍绑定历史提交 `935483de34016424a6efdf7d4073358550ab4c15`，不是当前开发主线。远端旧构建命令、默认 Pages 域与预览子域的 Access 策略，须在授权发布验收时重新核对。生产登录和权益仍待真实验收。Keystone 联合授权安全维护 [PR #76](https://github.com/bruceblink/forgelab/pull/76) 与安全 POST 注销迁移 [PR #77](https://github.com/bruceblink/forgelab/pull/77) 均已合并；PR #77 的模拟跨来源、客户端状态与准确候选 CI 通过，但用户真实 Cookie、COOP/COEP 和双站点联调仍待验收，见 [认证契约](docs/auth.md)。Browser Runtime 的 pnpm 缺失及 Cloudflare 的 lockfile 解析故障均已修复。离线机制与源码候选不得作为生产发布审批的替代。

## 贡献流程

从最新 `main` 创建独立分支。完成真实浏览器验收后提交 PR，经过审阅和 CI 验收，再使用 Rebase and Merge 合并。不要直接修改 `main`，不要绕过 CI，不要重写历史。提交作者使用 GitHub noreply 邮箱。

统一 Go 工具链固定 `1.27.4`；语言级别来自各固定 module 的 go.mod。新版不维护旧协议兼容层。上面的命令对应现行 Runner v2 本地参考构建；完整产品、离线、生命周期与阶段验收须以精确提交的 CI 和审查为准。CI 仅自动运行于 main push 与目标为 main 的 PR；两套工作流按同一明确路径排除清单跳过纯说明文档/指定示意图变更，其他任何路径（含审计、源码、实验、依赖、测试、CHANGELOG 和发布治理）仍触发完整门禁。两套工作流保留手动完整运行；纯文档 PR 不部署，且跳过不能作为技术或发布验收。详见 [CI 策略](docs/ci-policy.md)。

## 版本与发布

- [CHANGELOG](CHANGELOG.md)：未发布变更与已发布版本记录。
- [Release 规范](docs/release.md)：版本准备、准确主线 CI、Tag、静态制品、签名、GitHub Release 和部署证据的唯一发布治理入口。
- [部署手册](docs/cloudflare.md)：本地参考构建、Pages 配置核查、预览/生产验收及回滚。

本基线无 ForgeLab 正式 Tag 或 GitHub Release；尚未选定首个版本号。G6 未退出，不创建正式 Tag、不上传发布制品、不切换生产。ForgeLab 交付静态 Web 资源，当前无 OCI 容器镜像；若未来明确授权新增镜像，按 Release 规范另行验证 digest、签名和实际运行。

## 开源许可证

ForgeLab 自有源码自本次许可证更新起采用 [GNU Affero General Public License v3.0（AGPL-3.0-only）](LICENSE)。该声明不重新许可 go-sqldb、Unkernel、Go 工具链或其他第三方代码与资料；它们继续适用各自的许可证与原始声明。此前已授出的许可不因本次更新而撤回。历史许可来源和技术验收记录见 [2026-12-09 许可决议](docs/audits/g2-owner-license-policy-20261209.md)。
