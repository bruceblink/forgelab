# ForgeLab 开发计划：Unkernel Browser Runtime

架构决定（2026-11-28）：纯浏览器、静态托管、Local-first。Unkernel 是唯一用户实验执行引擎；不部署 Go API、Node Runner、容器执行池、数据库或 Wisp 代理。Go 原生 test/race 仅作为开发参考。P0 固定 fixture 已真实通过浏览器验收。历史服务端实现通过 P1a 清理，Git 历史保留，无自动 fallback。

## 统一 Runner 设计决议（2026-12-03，优先于下方历史记录）

唯一权威规范：[runner/contract/contract.md](runner/contract/contract.md)。`contract_version=2` / Manifest `schema_version=2` / `FL-CJSON-1`。不保留旧固定二进制模式、单文件编译、Execution Profile、旧协议兼容或降级路径。所有 Go 实验使用同一完整 module 编译、链接、测试、验收流程；固定与可编辑仅为 Manifest 数据差异。Go 1.27.4、Unkernel-only、Local-first、linux/arm64 保持不变。

P2 平台核心统一重构优先。dot 是唯一运行时代码研发责任主体：G0 核对主线与开放 PR；G1 完整 schema/向量；G2 provenance 与 DBL-0；G3 Module inventory/构建图/制品生成；G4 统一 Runner；G5 errgroup、Stage 01/05、真实多包样例及离线/故障验收；G6 原子替换审查。具体门禁见统一契约。当前 G1 尚未关闭，G2–G6 未完成。[PR #25](https://github.com/bruceblink/forgelab/pull/25) 的兼容式实现待 dot 对齐或替换，不按原样合并。只读历史验收、许可证/源码分发、F2/F3 门禁不被替换。

2026-12-03 已核对 Pages 生产当前绑定 `cc847de971aa71961d764e050a98b64830fab1a4`，自动生产部署仍启用；本次纯文档提交采用 `[CF-Pages-Skip]`，不修改部署配置，不跳过 GitHub CI。以下旧快照及验收数字均保留为历史记录。

## UI 原型基线（2026-11-29）

三张演示原型定义初版产品的界面边界。实现必须保持深色系统工具视觉、细分隔线、单色状态信号、等宽诊断文本和 Local-first 说明。

| 原型 | 实现区域 | 初版验收条件 | 状态 |
|---|---|---|---|
| Control Room Home | Personal 个人入口 | 恢复最近实验、展示本地进度、显示浏览器本地存储状态、进入实验详情 | 已完成 |
| Field Station | Personal 与 Administrator 工作区 | 切换个人和管理员空间、展示实验目录、静态发布检查、访问角色、许可证记录 | 已完成 |
| Signal Console | 实验详情与调试区 | 源码编辑、运行控制、Guest 阶段、验收检查、输出和结构化结果 | 已完成 |

三类界面共用同一浏览器应用壳层。Personal 和 Administrator 当前通过本地视图切换，Signal Console 的现有行为与元素 ID 是历史 UI 基线；请求与结果应按统一契约重构。Personal 活动记录写入 IndexedDB，并保留本地存储回退。当前 UI 主线提交为 `2b160d7`，正式入口为 `https://lab.likanug.top`。Keystone session bridge 已进入主线接入。

2026-11-29 界面修复将 Personal 内容、hero、实验卡片和响应式窄屏统一到同一宽度轨道。Signal Console 工具栏按钮统一高度并允许在窄屏换行。默认编辑源码改为可运行的 Go errgroup solution，Guest Run 已通过真实浏览器编译、链接和五项验收。

## PR 纪律

每阶段独立分支、单一主题、可复现测试、PR 审查；不直接修改 main。实际验收通过后才合并，失败保留证据。统一采用 GitHub Rebase and Merge（rebase），保留审查后的独立提交；不使用 squash 或 merge commit。提交作者使用 bruceblink 的 GitHub noreply 邮箱。已有历史提交不改写。记录 commit、依赖版本、测试命令及结果。未经确认不启用付费或修改域名/其他项目。

| 阶段 | 目标 | 验收门槛 | 状态 |
|---|---|---|---|
| P0 | 单 vCPU Browser Runtime + 固定 Go ARM64 fixture | JSPI、真实 guest 退出、五项检查、负向控制、取消、输出限制、损坏资源、无 fallback | 历史固定 fixture 验收（PR #2 / 39bedea）；新版执行路径退役该模式 |
| P1a | 移除历史服务端执行路径 | 无 API/Native Runner，保留开发期原生 Go 对照；CI 与 Browser Runtime 通过 | 已完成（PR #3 / edb258c） |
| P1b | 完善生命周期 | 实际运行中的 Guest 超时/取消、Worker 重建、资源损坏、日志溢出；明确浏览器崩溃与 OS 资源回收边界 | 已完成（PR #4 / 3ecc7d2，OS 回收测量仍待补充） |
| P1c | Cloudflare 静态预览 | 先生成仅正向验收的静态包及逐文件摘要；再完成对应源码分发审核与真实预览 smoke test | 静态包、在线生产部署已验证；离线预览构建成功，真实预览访问受 Access 限制；对应源码审核未关闭 |
| P2 | 统一完整 Go Module Builder 与 Runner | 单一契约/registry/管线；固定 Go 1.27.4 ARM64、全量 package/test DAG、离线 compile/link/test、编辑受控 | 设计基线已确定；G1 未关闭；新实现与真实 Guest 验收待完成 |
| P3 | 本地持久化 | IndexedDB、版本绑定、导入导出、重置和存储配额错误 | 已完成 `f1bfb8d`，保留本地存储回退和版本校验 |
| P4 | 静态上线与离线 | 无动态服务；缓存完整性、断网重启、更新不混用版本 | 进行中；F3.1–F3.3 已合入；F3.4–F3.7 在草稿 PR #12，受保护预览已构建、隔离 HTTPS 与源码候选分块验证通过；真实预览、鉴权和完整源码分发未完成，生产离线未启用 |
| P4a | 应用鉴权 | Guest/登录用户/付费用户/管理员角色、Keystone 会话、权限接口、API Token 校验、管理员页面门控 | 已完成 Keystone session bridge、内存 access token、能力接口和管理员门控；Keystone 侧 CORS 已写入 Fly 配置；支付权益同步和生产端到端登录验收待完成 |
| P5 | Zig/Rust 与 Linux 实验 | 固定工具链、实际兼容性和资源测量 | 待完成 |
| P6 | SMP/多 Guest/虚拟网络/快照 | 按机制逐项验证，原生性能对照不作为用户后端 | 待研究 |

## 当前路线（2026-11-30 状态快照）

| 顺序 | 目标 | 具体工作 | 验收条件 | 状态 |
|---|---|---|---|---|
| F1 | 发布一致性 | 使用固定正向构建包、inventory 和 Pages 自动部署，核对提交、资源摘要、COOP/COEP、Wasm MIME 和 `crossOriginIsolated` | `https://lab.likanug.top` 与提交资源一致，生产回滚点可识别 | pnpm CI 与 Cloudflare 构建修复已验证；已合并主线 `8089652` 包含 Unkernel 0.3.0 升级，但当前生产仍部署 `a1d1d08`；源码分发门槛仍开放 |
| F2 | Keystone 生产鉴权 | 使用 `dash.likanug.top` session bridge 完成登录、刷新、注销、能力读取和管理员页面门控 | 真实浏览器完成 Guest、登录用户、管理员路径，服务端能力和前端状态一致 | 代码已完成，生产端到端登录待复核 |
| F3 | 离线与更新 | 增加静态缓存策略、版本清单、断网重启检查和旧资源清理 | 首次加载、断网重启、更新切换和失败恢复均可重复验证 | F3.1–F3.3 已合入；F3.4–F3.7 在草稿 PR #12，真实 Pages 预览浏览器、Keystone 权限和源码分发待完成 |
| F4 | 付费权益 | 在 Keystone 或独立支付服务确定权益记录、同步、撤销和 webhook 幂等处理 | 付费能力由服务端计算，撤销后页面和受保护接口及时拒绝 | 等待支付系统接入 |
| F5 | 实验扩展 | 设计 Zig、Rust、Linux 机制实验的固定工具链、资源预算和验收契约 | 每种语言都有固定 pack、Guest 资源限制、真实浏览器验收和许可证记录 | 后续研究 |

当前开发优先级：完成 F3 对应源码闭包与合法预览验收，结合 F2 真实鉴权边界，再推进 F4 和 F5。Local-first 执行边界继续由 Unkernel Web Worker 承担，新增计划不能引入远程执行服务。

当前验收边界：本地 Host、编辑器、正常 Guest Run、取消重置、超时和输出溢出已通过。已合并主线 `8089652` 的 Unkernel 0.3.0 升级尚未部署到生产；历史 `2b160d7` 负向矩阵 pnpm 缺失由 `3271625` 修复，固定 pnpm 12.24.0；Cloudflare lockfile 解析故障通过显式 corepack pnpm@12.24.0 修复。生产 `a1d1d08` 的常规与 Browser Runtime CI 均通过；PR #12 的 F3.5 提交 `819e455` 的 [Browser Runtime CI](https://github.com/bruceblink/forgelab/actions/runs/46364231491) 亦通过。F3.6 提交 `1940e99` 的常规 CI 与 Browser Runtime CI 均已通过；F3.7 提交 `6ee872b` 的常规 CI 通过，但 Browser Runtime 正向离线回归在多标签页用例中失败：running 状态先于 Playwright Worker 创建通知，立即读取 page.workers 的断言存在竞态；负向矩阵通过。后续提交改为点击前订阅实际 Guest Worker 创建事件，并保留 Worker 存活、版本标记和终止检查。

## P0 历史约束（仅旧实现记录）

上游 release v0.3.0-261129-61519ce，固定下载摘要和内核摘要。基础 initramfs 不需要下载发行版，256 MiB Guest 内存，一次运行一独立外层 Web Worker；单 CPU，关闭 Guest 外部网络，不提供宿主命令和主机目录，9p 仅暴露已校验 fixture。固定路径参数，64 KiB 合并输出，沿用当时的 Runner Contract v1 状态及结果；该规范已被统一设计取代。取消/超时终止外层 Worker，不依赖 Guest 响应；浏览器没有 Worker join API，不能声称已独立验证 OS 资源全部回收。后台页节流会影响 timeout 精度。客户端数据不能作为服务端可信证明。禁止任意宿主执行。SDK 及内核许可证和第三方声明随分发，公开发布前核验 GPL 对应源码与许可证义务。

## 发布与回滚

Cloudflare Pages 静态托管不引入计算 Worker。COOP/COEP、application/wasm、同源资源。单文件不超过 25 MiB；大镜像和 R2 后置。预览验证失败不切换生产。使用固定构建产物，保留上一个已验证部署。ForgeLab 项目 `forgelab` 的正式入口为 `https://lab.likanug.top`。登录鉴权由 Keystone Phoenix session bridge 和能力接口提供，生产登录复核与付费权益同步仍待完成。

## P0 验收记录

[PR #2](https://github.com/bruceblink/forgelab/pull/2) 已合并，主线提交 `39bedea`。 [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/46133016432) 的参考实现和负向控制各通过 8 项宿主测试、3 项 Chromium 测试；[常规 CI](https://github.com/bruceblink/forgelab/actions/runs/46133016444) 通过。实际参考 fixture 退出 0、五项验收通过；负向 fixture 非零退出且存在失败检查。已验证取消按钮和缺失 manifest，尚未覆盖实际计算中的强制终止或完整浏览器资源回收，也未部署 Cloudflare。

## P1a 验收记录

[PR #3](https://github.com/bruceblink/forgelab/pull/3) 已使用 Rebase Merge 合并，主线 `edb258c`。 [CI](https://github.com/bruceblink/forgelab/actions/runs/46133367785) 与 [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/46133367884) 均通过，原生 race 重复 100 次、浏览器正负向真实执行均通过。旧 API 与 Native Runner 已删除。

P1b 的 CI-only ARM64 fixture 位于 web/tests/browser/fixtures，不进入 public 或 dist。测试在浏览器用路由替换 fixture 和对应 digest，实际 Guest 输出出现后才取消或触发 deadline，并检查 Worker 不再可见及随后新实例成功；不等同于测量宿主 OS 内存立即回收。真实浏览器崩溃、后台冻结和资源预算实测仍未覆盖。

## P1b 验收记录

[PR #4](https://github.com/bruceblink/forgelab/pull/4) 经 Rebase Merge 合并，主线 `3ecc7d2`。[Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/46133627549) 正向 7/7、负向 4/4（3 个压力用例按设计跳过），每组宿主测试 9/9；[CI](https://github.com/bruceblink/forgelab/actions/runs/46133627558) 通过。实际 ARM64 忙循环、取消、超时、Worker 重建、日志溢出和资源损坏均通过。没有将 Worker 消失等同于宿主 RSS 回收，也未测试浏览器崩溃或后台冻结。

P1c 已在正向真实浏览器测试通过后生成静态交付包和 SHA-256 inventory，并完成受限访问的 Cloudflare 预览与生产部署。公共匿名开放前仍需完成 Unkernel 及随包组件的许可证、第三方声明和对应源码审核，见 docs/cloudflare.md。

## P2 验收记录与设计边界

旧 P2 的真实 Chromium 记录：正向 9/9、负向 4/4，每组宿主测试 9/9，CI 参考编译链接约 16 秒。仅证明旧单文件实现，不能计入新完整 Module 的验收。

P2 新目标以 [统一 Runner Contract](runner/contract/contract.md) 为唯一规范。所有实验均从固定 Module inventory 和授权编辑出发，在真实 ARM64 Guest 中按确定性编译单元 DAG 完成 compile/link/test。只有外部固定依赖与标准库 archive 可预制；模块自有 package 必须真实编译。统一预算、摘要、结果与错误定义见契约，不在本计划重复。固定资源和 Go 官方工具链摘要均按契约核验。禁止旧预编译执行与单文件 fallback。完整新实现及资源/时间实测尚未完成。

## F3.4 后续验收（2026-11-30）

主线 a1d1d08 的 CI 与 Browser Runtime 已通过。实际 Pages HTTP 探测发现 /index.html 308 至 /；F3.4 仅映射 HTML 网络请求，保留清单键与严格摘要校验。仅既有 preview/initial 分支的 Pages 构建生成离线产物，main 构建不启用。隔离 HTTPS 回归通过。现有 pages.dev 根域和所有预览域均有拒绝所有访问的 Access 策略，禁止自行解除；真实预览浏览器验收及完整对应源码分发审核仍是发布门槛，见 docs/offline-preview.md。

## F3.5 分发审计（2026-11-30）

已检查真实 Wasm 内嵌文件、固定 Alpine APK、147 项源码输入（146 项摘要匹配、virglrenderer 精确提交归档）、Linux/virglrenderer/BusyBox 补丁应用与前端依赖声明。新增构建期浏览器许可证声明及独立源码候选摘要检查。对应源码闭包、持久分发方式、实际预览鉴权与 Keystone 边界仍未完成；PR #12 保持草稿，不启用生产离线模式。见 docs/offline-preview.md。

## F3.6 对应源码分发候选（2026-11-30）

已补充固定 Emscripten、LLVM、Binaryen 与 Zig 归档和溯源文件。真实候选共 162 项源码输入，856217600 字节 tar，35 个 <=24 MiB 分块；完整重组、162 条内容复核、确定性重建、7 项分发测试、6 项 Node 测试、运行目录拒绝测试及完整隔离 HTTPS 回归通过（真实 Guest 5 次，25/25 检查）。绑定 PR #12 F3.5 正向 CI artifact 15351094589 的实际离线 Runtime 摘要。分发候选仅保存在隔离环境，未上传或发布。详见 [源码分发](docs/source-distribution.md)。

F3.6 的远端 CI 与 Browser Runtime 均通过（run 46366978107 / 46366978242）。

## F3.7 源码闭包与发布预检（2026-11-30）

已直接下载生产域三个 Wasm 文件，摘要均与固定 Unkernel 发布一致。使用 Zig 0.16.0、固定 APK 和头文件重新构建完整 Guest initramfs，1562712 字节与实际生产内嵌归档逐字节一致；kwbox、Vulkan ICD、VA-API 驱动均重新编译匹配，BusyBox 为原 APK 复用。Emscripten 6.0.13 与 virgl 固定源码补丁重建得到相同 virgl.mjs/virgl.wasm。36 个固定 Rust crate 支持完全离线 Naga 重编译，Wasm 导入导出一致，原版与重建版本各通过上游 130 项非 GPU 检查，二进制摘要不同，GPU 未测。

新增独立只读发布预检：真实 F3.6 的 35 分块候选完整性再次通过，发布状态 BLOCKED。证据绑定索引与 Runtime 摘要，人工修改状态不能提升部分候选为批准发布。详见 [源码闭包与发布门禁](docs/source-release-gate.md)。

剩余阻塞：BusyBox APK 的精确静态链接构建来源及完整对应源码/许可审核；所有者批准的持久源码交付与独立备份、真实接收者下载校验；合法 Access 预览、Keystone 权益端到端验收。保持 PR #12 草稿、生产在线构建及现有访问控制；不将本地预检或可复现性证据视为法律合规或正式发布批准。

## Public 仓库状态及 F3.7 CI 修复（2026-11-30）

所有者已将 bruceblink/forgelab 设为 Public。通过无 GitHub 认证的公开 clone 验证生产提交 a1d1d08 可读；记录全部 16 个实验文件及两个构建脚本 SHA-256，见 docs/audits/public-source-access-20261130.json。GitHub 未检测到仓库级许可证，不擅自新增许可证。既有 F3.6 源码候选仍是 PARTIAL，不能把 ForgeLab Git 源码可达性等同于完整第三方对应源码发布。长期源码交付首选复用现有公开仓库的独立、版本化 GitHub Release 资产，需先完成审核并取得发布授权；无需默认创建新仓库。

F3.7 CI 失败记录 run 46370442614 保留。隔离环境实际 HTTP 与 HTTPS 全量回归各通过一次；每次观察 5 个真实 Guest Worker 创建事件、5 次真实 Go 1.27.4 Guest 执行、25/25 验收检查，多标签页、故障恢复、配额及回退均通过。运行时代码未修改；opensource.txt 固定到已公开的生产提交实验源码，导致静态版本摘要变化，旧 F3.6 候选不重新绑定。当前 PR #12 仍保持草稿，最新提交的 CI 按实际结果核对；未开放 Pages 预览或启用生产离线模式。

## Database Systems Lab（DBL）路线（2026-12-01）

ForgeLab Issue #16 将数据库实验作为独立路线纳入本计划：go-sqldb 是唯一数据库实现与教学事实来源，ForgeLab 是 Local-first、Unkernel-only 的实验与证据工作台。DBL 不复制整库、不维护第二套数据库算法。保留 errgroup 教学行为，执行实现迁移到统一 Runner；F1–F5 门禁不放宽。详细 DBL-0 审计基线见 [docs/database-systems-lab.md](docs/database-systems-lab.md)。

| 里程碑 | 范围 | 验收状态 |
|---|---|---|
| DBL-0 | 固定 go-sqldb Stage 01–05 来源、标签、工具链、Runner Contract、许可证/源码分发证据和实验映射 | 进行中；只完成基线记录，未完成逐 Stage 证据闭包 |
| DBL-1 | 统一 Runner 下 Stage 01 与 Stage 05 的真实完整 Module 试点 | 依赖 P2 统一重构及 DBL-0 门禁；未注册、未验收 |
| DBL-2 | 依赖顺序完成 Stage 01–05，覆盖 Guest-local reopen、固定 fixtures、负向和资源/取消验收 | 未开始 |
| DBL-3 | 使用已有统一编辑机制设计与验收数据库可编辑实验（不另建管线） | 未开始 |
| DBL-4 | Stage 06 Secondary Index/Range 及后续阶段逐阶段对齐 | 等待 DBL-2 验收 |

DBL 实验必须使用固定 immutable commit/tree、artifact manifest 与 SHA-256，真实浏览器 Guest 执行和独立 PR/CI/Rebase 工作流。原生 Go 1.27.4 test/race/vet 仅作开发基线，不能替代用户侧 Guest 验收。未运行的测试、未核验的许可证和未完成的源码分发审查不得标记为通过。

## Unkernel 0.3.0 源码候选包门禁迁移（2026-12-01）

基于主线 0dc7381，在隔离环境真实复现 PR #13 P1 的 `kernel not covered by audit`。显式版本目录注册表绑定完整上游 tag 与内核 SHA-256，新版同时校验 21 个分发文件的完整清单；未审计版本、摘要不符、混用补充目录、缺失源码和负向产物均拒绝。历史 0.2.0 证据保留。使用 Go 1.27.4 构建本地参考产物并生成独立 162 项源码、35 分块候选包，归档成员及完整性验证通过；当前版本完整对应源码、许可证、上游重建及公开发布仍未通过。默认发布预检绑定新版证据，返回 BLOCKED。未推送、合并、发布或部署。详见 [源码分发迁移](docs/source-distribution.md#unkernel-030-source-candidate-migration-2026-12-01)。


## DBL 联合开发治理（2026-12-02）

ForgeLab 是 Database Systems Lab 的唯一主导项目与验收入口。后续数据库相关开发采用联合开发模式：

- **ForgeLab** 负责需求拆解、实验适配器、Unkernel ARM64 Guest 执行、真实浏览器验收、证据归档、CI、审查和 Rebase 合并。
- **go-sqldb** 保留为数据库实现、阶段源码和冻结测试输入的事实来源，但不再单独维护自己的开发节奏、独立路线或与 ForgeLab 重复的验收流程。
- 任何数据库实现变更必须先在 ForgeLab DBL 路线中登记影响的 Stage、固定 commit/tree、artifact manifest、许可证 provenance 和验收矩阵，再按联合 PR 工作流实施。
- 仅涉及 go-sqldb 实现的提交，也必须由 ForgeLab 的 DBL 任务驱动并在对应实验验收后合并；不创建脱离 DBL 的独立 go-sqldb 功能路线。
- 冻结 tag、历史快照和公开许可证记录保持不变；禁止用联合开发名义移动冻结 tag、复制整库、绕过源码分发门禁或提前发布。

联合开发下一步先按 G1–G4 完成 P2 的统一核心重构及 DBL-0 证据闭包，再实施 DBL-1 Stage 01/05；不创建独立 DBL Runner。DBL-0 的不可变 provenance、artifact manifest、第三方依赖闭包和 Guest 验收门禁仍然有效。
