# ForgeLab 线性开发计划：平台冻结与实验扩展

现行计划，2026-12-25。此文件是唯一活动开发计划；[统一 Runner Contract](runner/contract/contract.md) 是唯一执行语义来源，[目标架构](docs/design.md) 定义模块职责。旧的八阶段计划保留在 [PR #36 合并基线](https://github.com/bruceblink/forgelab/blob/d93b0d4cd7419fa01da32609280489ad970e37a5/DEVELOPMENT_PLAN.md)，不再作为平行开发路线。

## 1. 最终产品与开发边界

ForgeLab 是浏览器原生、Local-first 的系统工程实验工作台。用户阅读实验、编辑授权源码、在真实 Unkernel Guest 内编译、链接和测试完整 Go module，查看结构化证据并复跑。

**2026-12-26 负责人新增产品决策：** 全面重写新前端，打造完整、现代 SaaS 风格产品。新的产品信息架构、交互、视觉、功能和验收唯一目标见 [ForgeLab Product Frontend VNext](DESIGN.md)。既有前端作为可运行回归/发布基线，不再由旧样式约束新方案。SaaS 风格不是授权远程执行、商业化或多租户托管。

连续开发时期：

- A：完成剩余 G6 技术核心闭环，冻结执行环境、Runner/Builder/Registry/契约与真实证据边界。现有 #81 继续原门禁，不改变其验收。
- F：产品前端 VNext。F0 仅设计、用例、原创高保真合成原型，可在 A 收口时独立推进；F1–F4 在 G6 技术核心验收后，形成隔离候选前端，保留真实执行核心，重新验收新 UI 发行、数据与离线接线。F 完成前不替换默认生产入口。
- B：待 A 与 F 全部通过并冻结准确产品身份后，仅增加或扩展实验内容，复用固定 Module Builder、Registry、Runner、VNext 工作台和证据格式。

WIP=1 实现切片；并行只允许 F0 只读设计与 A 原有验收。A 未通过不推进 F1–F4 或 B；F 未通过不进入 B。B 不再维护通用平台功能路线。Rust/Java/Elixir、商业化、远程执行、容器池、API/数据库/消息队列、多 Guest/虚拟网络/快照等仍不在活动计划。前端全新设计是负责人唯一新增授权，不扩大运行时、安全或服务端边界。

## 2. 当前事实与冻结状态

**主线核查基线（2026-12-25）：** 本次更新基于 `75c673d5b102ace0d7e8ac080df86e9d5f81ccf4`，Git Tree `9a4bac3249cbd789b4367a329ca0284944162013`。G0–G5 均已通过，G6 仍为 PARTIAL，平台尚未 CORE_FROZEN。G6 独立 Git 对象来源证明已随 [PR #75](https://github.com/bruceblink/forgelab/pull/75) 合并并通过准确主线门禁；本计划后文保留各增量的历史证据。当前实现仍只推进 G6 剩余退出条件（F0 可独立设计，不修改核心）：新 module 的独立来源到真实 Guest 端到端验收、跨版本隔离、核心文件摘要与变更范围门禁，以及准确提交的全量 CI 和发布门禁验收。全部闭合前不进入 B、不创建正式版本或触发 ForgeLab 生产部署。

- 环境锁：[runner/platform-environment.lock.json](runner/platform-environment.lock.json)，身份 `forgelab-go-arm64-20261210-python31411`，负责人批准 Python 专项迁移，PR #47 已验收合并；旧环境锁与历史绿色 CI 保留为原身份证据。G4 新版离线候选在本地实测 Cache.put NetworkError，改为缓存同一份已验证字节后完整 HTTP 离线矩阵通过；不等同真实 HTTPS、Pages 或生产发布验收。
- G0–G5 均已正式验收通过；G6 进行中。G4、G5 退出记录分别见 [G4 退出验收](docs/audits/g4-exit-acceptance-20261211.md) 与 [PR #66 正式回执](https://github.com/bruceblink/forgelab/pull/66#issuecomment-7668655191)。截至 2026-12-25 主线核查，G6 各已合并增量包括 [PR #75 Git 来源证明](https://github.com/bruceblink/forgelab/pull/75)；仍需新增 module 端到端、跨版本隔离、核心摘要/变更范围和发布门禁验收，不能把研究结果、历史 CI、局部专项或环境锁通过视为 CORE_FROZEN。
- DBL-0 技术来源证据闭包已验收；go-sqldb Stage 01/05 未完成 v2 注册。PR #32 的 SQLite 宿主机探索、#33 Guest 诊断、#34 DBR-01 原型均为历史研究证据。DBR-01 修复 source ID 前的原始日志只绑定旧源码。DBR-02 未实施，TCP/QUIC 600 次正式 Guest 矩阵未执行。统一保留在研究储备。

**2026-12-26 本次前端设计核查：** main `0759bc7d02641dc25d7ca6137971ae07a966f2d3`；运行时 [PR #81](https://github.com/bruceblink/forgelab/pull/81) exact head `25e438c1bc4aa3be0b855c70db38cca847a120e8` 本地真实双修订 Guest 6/6，通过私有正反向回归。远端 native-reference/web/contract-reference 已通过，Browser Runtime 当时仍执行；未合并，不计入产品 Registry、不关闭 G6。前端 F0 仅设计。

冻结分两层：ENVIRONMENT_PINNED（版本和配置锁入主线、CI 通过）与 CORE_FROZEN（G6 真实平台验收完成）。这两者不得互相代替。

## 3. A：一次性平台闭环

### G0 — 对齐基线与冻结环境

收敛计划、架构和实验范围；固定内核、Go 工具链、构建/验证版本、依赖锁和目标预算；冻结普通 PR 中的环境锁字节。核对实际主线、PR、验收证据、研发责任及可观察的在途变更。允许独立的契约/证据/构建治理变更，不启动第二个活动运行时实现。

当前环境基线：Unkernel v0.3.0-261129-61519ce；Go 1.27.4、linux/arm64、GOARM64=v8.0、CGO_ENABLED=0；Node.js 24.22.3、pnpm 12.24.0；Playwright JS 1.65.1、Chromium 159.0.8154.6/revision 1255；正式 CI Python 精确固定 3.14.11（2026-12-08 正式发布，2026-12-10 负责人批准）。2026-12-11 负责人明确接受本地 Sprite 的 Python 3.14.x 补丁版本差异（已观察 3.14.4），只记录实际偏差，不单独阻塞本地开发或验收；正式 CI 及环境锁不变。构建主机与用户 Guest 分开；GitHub Actions 的 Linux 构建主机不是 ForgeLab 的用户执行后端。确切摘要与校验脚本见 [环境锁说明](docs/platform-environment.md)。

退出：锁文件及检查合并，CI 通过，来源与当前研发责任明确；不得将不可访问的协同工作状态标记为已核实。

**G0 验收记录（2026-12-08）：PASS / OWNER-CONFIRMED。** 环境冻结验收及主线 CI 已通过；项目负责人明确确认 dot 已接手，[Issue #41 交接记录](https://github.com/bruceblink/forgelab/issues/41#issuecomment-7508001088) 已记录并关闭。此为负责人确认，不是对 dot 私有任务 ID、执行环境或工作树的独立认证。该交接为当时组织决议；现行研发责任以第 5 节 2026-12-10 负责人新决议为准。实际写入前核对自己的执行环境、精确 main/PR、工作树和可观察的在途变更，不启动竞争性实现。此项持续检查不扩大 G0 技术冻结范围。


### G1 — 完成唯一契约组件

保留已有三份 Schema、FL-CJSON-1、严格解析、身份/依赖图/配方校验和错误映射。原始完整评审包不可恢复的部分，使用新身份的独立候选向量，经审查明确替代范围，不改写历史摘要。关闭 Issue #37 及剩余覆盖缺口；可信 Go 元数据尚未证明的未引用源码必须拒绝。完成生产校验组件的接口、完整固定向量与 CI，不另写执行协议。

退出：候选替代范围确认、完整契约与生产验证组件可复核，旧协议拒绝；运行时的实际统一接线及故障证据在 G4/G5 验收。G1 不以单个候选 PR 合并判定关闭。

**G1 验收记录（2026-12-09）：PASS / DATA CONTRACT。** 验收基线 `4ebf1c065a986751ecbefa97037c34cd150b8613`，Git Tree `e4ecb701ac504098db4baefb304f2ca0a37871b9`。[最终验收决议](https://github.com/bruceblink/forgelab/pull/42#issuecomment-7539985993) 确认全部 G1 组件及独立替代向量的接受范围；PR #42 普通审查无发现，主线全量 CI 通过，实际复跑 Node 341/341、Chromium 61/61、环境 11/11、三语言基础向量 60/60、Go 独立制品 59/59、重新打包 4/4、独立 Python 复核均通过。旧完整评审包未恢复，不改写历史身份。接受当前受控 gzip/USTAR profile、分层验证接口及固定数据错误映射；不把诊断辅助函数作为执行许可。真实 Go 元数据/合法排除、来源/许可/依赖档案、真实编辑/进程观察、终态锁与资源证据仍分别按 G2–G6 验收。当前活动旧 Runner 尚未替换。写入前核查按第 5 节现行协同规则执行。

### G2 — 固定首批实验来源与构建证据

完成 errgroup provenance 与 DBL-0；以 go-sqldb 为数据库实现/教学唯一事实来源，验证固定 commit/tree、Go 1.27.4 活动文件与排除原因、全部测试变体、历史 WAL/hex、依赖及许可来源记录。不能从文件名或声明推断不活动源码；合法排除须有可信构建证据，不得静默省略。冻结 tag 不移动。

退出：所有首批实验有明确来源、完整输入及可复核的技术依赖闭包，技术缺失项阻塞注册。当前 ForgeLab 自有源码采用 [AGPL-3.0-only](LICENSE)；按 [许可政策决议](docs/audits/g2-owner-license-policy-20261209.md) 记录许可证及分发法律风险，不将法律审批作为独立内部技术或发布门禁。

**G2 验收记录（2026-12-09）：PASS / MERGED。** [PR #43](https://github.com/bruceblink/forgelab/pull/43) 的验收提交为 `94473d8a5f31bc46496234d7c7f2bd77965ab609`；[CI](https://github.com/bruceblink/forgelab/actions/runs/48259216130) 与 [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/48259216144) 全部通过，[普通审查](https://github.com/bruceblink/forgelab/pull/43#issuecomment-7540150878) 完成且无发现。Rebase 合并后的主线为 `8e884177deadbfc4fc0ff318f198b6e8a5bfe105`，Git Tree 与验收提交一致，主线两套 CI 复验通过。许可风险按负责人决议记录。 [来源审计及历史 WAL 复跑](docs/audits/g2-source-admission-20261209.md) 记录 Stage 01–05 固定 tag/commit/tree、目标 ARM64 的实际 Go package/test 依赖元数据与开发主机 test/race/vet；五阶段均通过，无外部 Go module 依赖记录。PR #19/#20 历史 WAL 各 15 行，两次生成字节一致，冻结 Stage 05 通过原生兼容性验证；固定摘要与可执行开发复跑脚本已提供。两份合成历史 WAL 原始字节已在 [固定留存目录](docs/audits/g2-history-wal-20261209/README.md) 归档，并以原始摘要和 Stage 05 原生复验绑定。原始日志已在既有授权开发环境的持久化私有目录留存，30 份历史绑定记录、15 份补充记录共 45 份逐文件校验通过，检查点 v38 已创建并确认；[公开索引与许可来源核查](docs/audits/g2-retention-license-20261209.md) 不包含原始日志。旧 errgroup 命令 package 与 negative_control 原生证据保持不变，纯库输入迁移见下。

G2 已补充 [五阶段逐文件来源清单](docs/audits/g2-inventory-20261209/README.md)：103 条固定文件记录、54 条本地编译变体记录（按快照累计），独立重复生成字节一致。Stage 05 的历史 fixture 工具由显式 Go 元数据证明排除于默认活动 package；未分类文件、未审查排除及不一致变体均拒绝。17 项来源审计回归已通过并纳入 CI。

G2 已补充 [errgroup 固定纯库输入迁移证据](docs/audits/g2-errgroup-input-20261209.md)：核验 16 个历史来源文件，确定性材料化 12 个候选文件，保留两个活动纯库 package、四个本地编译变体、五项原始测试及固定 x/sync 依赖。参考解答仅替换一个授权文件，不增加导入；starter 四项预期失败，solution 五项通过，solution race、两者 vet 及 ARM64 交叉编译通过。七项来源变换回归通过，实际迁移证据重复生成字节一致并纳入 CI。此为开发期输入候选，不是正式 Registry/Runner 输入。

G2 已补充 [独立真实多包验收样例](docs/audits/g2-real-module-20261209.md)：9 个固定输入文件、2 个活动纯库 package、7 个实际本地编译变体、5 个顶层测试和 2 个子测试。原生 test/race/vet 及两个 ARM64 测试目标交叉编译通过；实际负例验证同名测试按 package 隔离及相对路径 fixture 缺失失败。保留真实外部测试 ImportMap，证据重复生成字节一致，纳入 CI。此为 G5 输入，未注册或执行真实 Guest。

[负责人许可决议与最终技术核查](docs/audits/g2-owner-license-policy-20261209.md) 已记录 GPLv3 / AGPLv3 声明、固定 Go ARM64 归档与 Unkernel 许可来源、历史对应源码候选实际完整性复验和法律风险；原始预检 BLOCKED 及未验证项目保留。最终审查已修复历史 WAL 复跑仅依赖 Git status 的来源完整性缺口；17 项来源审计回归及真实固定源码 WAL 复跑通过，隐藏工作树变动在生成前拒绝，详见 [最终审查记录](docs/audits/g2-source-admission-20261209.md#十二最终审查历史-wal-复跑来源完整性)。G2 已按上述证据完成最终 CI、普通审查与 Rebase 合并；当前按顺序推进 G3。实际 Tag 再核验、完整 archive/recipe 和真实子进程测试语义分别按 G3/G5 验收。不得提前注册实验、改变冻结环境或部署。

### G3 — 完成唯一通用 Module Builder

实现完整 inventory、package/test DAG、固定依赖 archive、真实 Go test recipe、testmain、importcfg/linkcfg、bundle、Manifest 和 Registry 的数据生成。实验自身 package 在 Guest 编译，外部固定依赖/标准库允许预制。无实验专用构建器，无任意动态下载。

退出：同一构建器支持真实多文件、多 package、同包/外部测试；可重建确定性输入身份，预算和篡改负例通过。

**G3 验收记录（2026-12-10）：PASS / MERGED。** [PR #44](https://github.com/bruceblink/forgelab/pull/44) 的验收提交 `13e5b6b52d5c3371e043d1f3d5bc2c389df1718b` 通过全部 5 项 CI 与最新提交普通审查，无未解决意见；[最终验收决议](https://github.com/bruceblink/forgelab/pull/44#issuecomment-7573255604)。Rebase 合并后实际主线及 Git Tree 见第 2 节，源分支已删除，主线复验全部通过。 [构建图阶段验收](docs/audits/g3-module-graph-20261209.md) 记录开发期通用构建组件 `runner/builder/module_graph.py`：固定输入字节、实际 Go 元数据、内部/外部测试变体、标准库与固定 vendor 依赖 archive 摘要、原始生成 testmain、完整 importcfg/linkcfg、源码与配方记录及 base_module_sha256。四个首批固定输入均实际生成，两次独立源码快照输出一致；本地 19/19 回归通过（CI 默认 17 项，另两项需要本地固定数据库 checkout）。仅修改开发期 Builder 与 CI/证据，不接线活动 Runner。上述增量已验收合并。

[完整制品与参考编译验收](docs/audits/g3-module-bundle-20261209.md) 新增同一开发期 Builder 的实际字节装配、官方目标工具链校验、依赖 ZIP / go.sum / vendor 闭包、确定性 USTAR/gzip 分块、Manifest 与私有候选 Registry 生成；四个首批输入均通过现有 G1 完整字节/身份/配方验证，实际 35 个编译单元、11 个目标使用固定 Go 宿主工具交叉编译/链接成功。13 项制品回归通过；默认 CI 下载一次固定 Go ARM64 发行包及 x/sync ZIP，核对固定摘要后验证独立样例与 errgroup；两份实际数据库 checkout 为本地可选验收。未执行 AArch64 二进制、未发布或注册实验、未接线活动 Runner。此次实测开发 Python 3.13.17 与冻结 CI 3.13.18 有一个补丁版本差异，冻结锁未修改，远端 CI 已通过。

[独立冷缓存验收](https://github.com/bruceblink/forgelab/pull/44#issuecomment-7553673465) 使用两套独立初始空 Go build/module cache 重建四个候选，两套各 24 个输出文件、97,005,241 字节逐字节一致，且与原固定制品身份一致（同一开发主机，未宣称跨主机可重现）。G3 已按顺序闭合。G4/G5 仍须用真实 Unkernel Guest 编译/链接/测试，宿主构建对照不作为执行后端或 Guest 验收。

### G4 — 完成统一 Runner v2

一条 Host/Worker/Guest/Compiler/Result Validator 管线。所有实验通过固定 module 输入和授权编辑执行；每次新 Guest、实际 compile/link/test、唯一终态、真实退出、取消/deadline、输出预算、清理。移除旧四字段请求、固定预编译执行、单文件、固定 CHECKS 和 fallback。

退出：协议、编译图、资源及证据均接入唯一运行时，正负向测试通过。开发期不得发布新旧混合版本。

**历史参考增量（PR #45，已合并）。** [真实 Guest 输入接线参考](docs/audits/g4-guest-input-reference-20261210.md) 复用已验收 G3 errgroup 私有候选及现有 G1 校验器；两次独立 Chromium Worker / Unkernel Guest 在 768 MiB、单 vCPU、无内存降级配置下完成 149/149 文件实际读回、只读写入拒绝、实际 Go 1.27.4 compile/link 版本核验及一个固定普通编译单元的真实 spawn/退出/产物摘要，两次 archive 摘要相同；Guest stop 已观察、Worker terminate 已调用。真实分块篡改在浏览器/Guest 创建前拒绝。仅测试路径，不实现竞争性 Runner，不执行完整 DAG/link/test，不授予成功结果或实验注册。

**G4 历史核心增量（当时为 PARTIAL / CORE MERGED）。** [核心组件验收记录](docs/audits/g4-runtime-core-20261210.md) 与 [PR #47](https://github.com/bruceblink/forgelab/pull/47) 绑定实际 Supervisor、Worker、Guest、编辑检查器与真实制品接线。37 项 Node 回归（含 27 项新 Supervisor）、22 项 Go 编辑检查子测试、19 项构建图、13 项制品回归及 10 项真实 Guest 场景在本地通过。核心增量已通过最新提交完整 CI 与普通审查并 Rebase 合并；合并不代表 G4 整体 PASS。

[PR #48](https://github.com/bruceblink/forgelab/pull/48) 历史产品迁移候选：固定 Registry/Manifest/Bundle、Web UI、v2 工作区、唯一 Worker、统一构建与 format 2 离线缓存；删除旧活动执行路径和预编译实验构建入口。原提交 f671d2afe2a74fddfa46aa13fdcc28f16d593663 的五项 CI 已通过，普通自动审查无法完成，未合并。现将同一 G4 范围的实际工作区与 Host 解压资源闭合修复纳入该 PR，不建立第二集成分支。

[2026-12-11 实际工作区与资源闭合验证](docs/audits/g4-workspace-closure-20261211.md)：Guest 实际源码/fixture 只读挂载、有效字节读回及固定非特权测试身份验证通过；Host 取消/deadline 等待真实原生解码器关闭后才释放 admission。独立复跑 G1 341/341、Web 41/41、真实 Guest 集成 10/10；实际生命周期、输出边界和完整 HTTP 离线复验通过。未证明 OS 物理资源回收、通用权限逃逸或实际 HTTPS/Pages/鉴权。

[PR #48 最终验收](https://github.com/bruceblink/forgelab/pull/48#issuecomment-7610938660)：独立代码审查、PR 全部五项 CI、Rebase 合并、实际 main 5a4f0721af9c2f59a32599a063a88cab997798d0、Git Tree 9961139c9315e4590866cb4e2d2b81f56d0a9848、源分支不存在及合并后的 [CI](https://github.com/bruceblink/forgelab/actions/runs/48718377793) / [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/48718377634) 全部五项作业通过。该增量已验收；G4 整体仍为 PARTIAL。

[PR #49 主线验收](https://github.com/bruceblink/forgelab/pull/49#issuecomment-7614248717)：实际 main fe22659626919b331405927475841c08ae527100，Git Tree c7396512d44b1658c33f7dc0f048469cdb8eb9a8；[CI](https://github.com/bruceblink/forgelab/actions/runs/48736118058) 和 [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/48736118075) 共五项作业通过，产品浏览器 22/22、真实 Guest 集成 10/10、完整 HTTP 离线矩阵通过。该异常存储恢复增量已合并；[合并后实质审查意见](https://github.com/bruceblink/forgelab/pull/49#discussion_r4884679029) 指出 IndexedDB 无法打开时 fallback-only 重置仍不完整，该缺陷随后由 PR #51 修复并完成主线复验，原审查线程已解决。

[Issue #46](https://github.com/bruceblink/forgelab/issues/46) 的 G4 后续缺陷修复与验收链。[Worker Registry 授权闭合](docs/audits/g4-worker-registry-20261211.md) 修复实际 Worker 使用消息 binding 充当授权来源的契约缺陷；产品 Worker 与 Host 使用同一构建时固定 Registry 的独立快照，私有集成样例仅在测试环境提供固定测试 Registry。[PR #50 最终验收](https://github.com/bruceblink/forgelab/pull/50#issuecomment-7616306126)：独立审查、完整 PR CI、Rebase 合并与实际 main 47f1741f31d8f712b41f177896306fae06da9739 / Tree a45c2d244391b10842749166bca64f051875772c 的两套主线 CI 均通过；实际 Guest 13/13、产品浏览器 22/22、负向生命周期 9/9，Worker Registry 授权闭合增量已验收。源分支不存在。[PR #51 最终验收](https://github.com/bruceblink/forgelab/pull/51#issuecomment-7619978827)：fallback-only 重置修复已独立审查、完整 CI、Rebase 合并；实际 main `1d04cb0ec5ee02f5191874bdafd364dc3dabcc93`、Tree `7b00b8cc7d90268016ac716c2e870ee64e0f9e0f`，两套主线 CI 全部五项作业通过。产品浏览器 26/26、负向生命周期 11/11；历史记录保留，暂不可访问的主库不虚报删除。[PR #52 最终验收](https://github.com/bruceblink/forgelab/pull/52#issuecomment-7621636066)：终态耗时修复已 Rebase 合并，实际 main 8894b204dad00d1af0d2b6039777212a9836b377 / Tree 19640dbeb54639b6974d837e3ffc597c0a389cf4，PR 和主线各五项 CI 通过，Web 45/45、G1 341/341、实际 Guest 13/13、产品浏览器 26/26、负向生命周期 11/11、真实解码关闭及完整 HTTP 离线矩阵通过。[PR #53 最终验收](https://github.com/bruceblink/forgelab/pull/53#issuecomment-7624547961)：非法 Unicode 请求关联字段修复已 Rebase 合并，实际 main a7887c2a0c3d6998e896c862fd0a12c06f2f6a46 / Tree e2fb4e94e1119a8ac06d74fbeee0dc4a859eaded。PR 与主线各五项 CI 通过，九个非法输入子场景、Web 46/46、G1 341/341、真实 Guest 13/13、产品浏览器 26/26、负向生命周期 11/11、完整 HTTP 离线矩阵与正式冻结环境通过。本地 Python 补丁差异经负责人接受，原记录保留。现行契约允许强制终止后的 Guest stop unconfirmed；Worker terminate called 不等于 OS 物理资源回收，不能额外宣称此类证明。**G4 退出验收（2026-12-11）：PASS / RECORD INTEGRATED。** [正式审计](docs/audits/g4-exit-acceptance-20261211.md) 将四类 G4 退出条件与准确代码基线、完整 push CI、真实 Guest 场景、本地独立复跑及已解决审查线程绑定。此次只归档验收证据和更新计划；记录 [PR #54](https://github.com/bruceblink/forgelab/pull/54#issuecomment-7625502081) 已完成审查、五项 PR CI、Rebase 与准确主线复验，Issue #46 已关闭并补齐正式回执。G4 PASS，按顺序进入 G5。第一项只验收 errgroup；多包私有样例、Stage 01/05 尚未完成 G5 产品验收，不提前注册。CORE_FROZEN 尚未达成。

### G5 — 完成首批真实验收

严格依次验收 errgroup、独立真实多包样例、DBL-1 Stage 01、Stage 05。保留现有 UI 与 IndexedDB，完成阅读→编辑→运行→故障分析→重跑→保存/导出。覆盖断网、资源损坏、取消、超时、输出上限、清理与缓存身份，记录实际 Chromium、Guest、工具链、制品和运行证据。Stage 05 试点不代表 Stage 02–04 已独立注册。

**G5 当前状态：PASS / G5.1 PASS / G5.2 PASS / G5.3 PASS / G5.4 PASS。** [errgroup 学习闭环实测](docs/audits/g5-errgroup-learning-loop-20261211.md) 和 [机器可读真实终态](docs/audits/g5-errgroup-learning-loop-20261211.json) 绑定已验收 G4 主线及新增测试。[PR #55 最终验收](https://github.com/bruceblink/forgelab/pull/55#issuecomment-7626513249)：实际 main `e0f4cadf74ff4834be75b3c76649eae5f23dccc8` / Tree `f47cbe0028d68ddb99ccebb5aca939605b2ae28c`，PR 和准确主线 CI 各 5/5，G1 341/341、staged Web 46/46、真实 Guest 13/13、产品 27/27、负向生命周期 11/11、完整 HTTP 离线矩阵及冻结环境均通过。新增学习闭环三次实际 Guest，主线 starter exit 1、两次授权编辑/导入后重跑 exit 0，检查 1/5、5/5、5/5，保存/导出/刷新恢复及历史隔离通过。G5.1 正式 PASS。

G5.2 第一增量：[多实验制品暂存及验证](docs/audits/g5-multi-asset-set-20261212.md) 复用既有两个真实候选和同一 Builder/验证器，私有双条目集合 7/7 回归通过，固定实验无编辑权限，跨身份替换、重复/缺失/额外目录、失败不生成部分集合均拒绝。Web 46/46、G1 341/341、离线清单/许可证 6/6、Pages 预览 1/1、静态构建通过；现有正式 errgroup catalog 及 40 文件静态 inventory 原字节不变。完整 corpus 构建纳入新增回归。[PR #56 最终验收](https://github.com/bruceblink/forgelab/pull/56#issuecomment-7629693609)：实际 main cac148eca0825e4ab160142bbd42d9a0543d4718 / Tree a2c8167d33d058b2598ad84e8ed13aca31d16bfb，准确 PR/主线 CI 各五项通过，真实双制品 7/7，原有产品、Guest 和离线矩阵无回归。基础增量 PASS。

G5.2 第二增量：[多实验离线发行身份](docs/audits/g5-offline-release-set-20261212.md) 将静态 inventory / offline Manifest 迁移为 format 3 runners 集合，Runner Contract v2 不变。实际同一打包器、同一 Service Worker、完整真实双制品的私有环回 Chromium 安装及断网资源读回通过；新增回归 6/6，两个 Manifest、七个分块均实际验证，断网无网络请求。正式 catalog 与运行时不变。[PR #57 最终验收](https://github.com/bruceblink/forgelab/pull/57#issuecomment-7637381039)：实际 main 6f2a37a897d4712119bbcf9e8236e224c504eadc / Tree 5b5f2b25074f35d266717740b1b9c8170c382a23，PR/主线各五项 CI 通过，双制品离线 6/6，9/9 断网资源读回、0 网络请求、完整 HTTP 矩阵及既有产品回归均通过。离线发行集合增量 PASS；跨格式旧发行实机更新未验收。

G5.2 第三增量：[实验选择与工作区隔离](docs/audits/g5-workspace-selection-20261212.md)。页面绑定编译时 Registry 中的 Manifest 身份，实验选择与 hash 导航经同一保存/运行门禁；固定实验 edit=null、无源码编辑，工作区与 fallback/pending/history 按 Manifest 分离，旧全局历史仅由默认 errgroup 导出。私有双候选产品构建复用同一 UI/Runner，实际 Chromium/Unkernel 固定样例完成 7 个编译单元、2 个链接及测试目标、5/5 检查、exit 0；保存失败拒绝切换、运行中 hash 切换拒绝、跨身份导入、fallback 恢复和独立重置均实测。此增量当时的正式 catalog 仍仅 errgroup。[PR #58 最终验收](https://github.com/bruceblink/forgelab/pull/58#issuecomment-7641833042)：实际 main e36a2a4702df465c43efac0d982c9e0b0fb6e8d7 / Tree a9127bee854bd2009fc00e74b1f375bcb93baa51，PR 与准确主线 CI 各五项通过，实际双候选 Guest 7/2/5、exit 0，六项隔离断言与完整 HTTP 矩阵均通过。工作区隔离增量 PASS。

G5.2 第四增量：[正式双实验注册与真实产品验收](docs/audits/g5-registered-multi-package-20261212.md)。默认构建与编译时 catalog 原子选择同一审核双制品集合，保留 errgroup 原身份、固定多包 edit=null；不新增执行后端。实际正式候选构建、在线工作区隔离、实际 Unkernel Guest 集成（14 项，保留验证过的未注册测试专用 revision 与矛盾 binding 拒绝）、实际双实验离线运行与固定缓存分块损坏拒绝均通过本地验证。两实验离线各 5/5 checks、exit 0；9 个制品资源 SHA-256 匹配，无应用资源网络请求或响应，浏览器级 Worker 更新探测被服务端阻断。旧产品 27/27、Web 46/46、G1 341/341、原静态与离线回归通过。[PR #59 最终验收](https://github.com/bruceblink/forgelab/pull/59#issuecomment-7643057380)：实际 main f3529e53ac3072373f3c764d69366d50c75f435a / Tree 9a83ed438f9c0b0077c488bc33c32a8f3a5bf6e3，准确 PR/main 各五项 CI 成功，从源重建双制品、实际 Guest 14/14、产品27/27、负向11/11、双制品与工作区8/8、双实验离线6/6、完整 Python HTTP 矩阵均通过。正式注册增量 PASS。

G5.2 第五增量：[固定多包生命周期与退出证据](docs/audits/g5-fixed-lifecycle-20261212.md) 及 [实际结构化记录](docs/audits/g5-fixed-lifecycle-20261212.json)。固定实验真实 compile 阶段取消、Manifest 加载 deadline、缺失 Manifest、损坏 artifact 分块及三次独立恢复运行在正式产品构建实测通过（新增浏览器测试3/3，7次不同 run_id/7个 Worker；其中三次成功各7编译单元/2测试目标/5检查，输出402字节、未截断；取消明确 guest_stop=unconfirmed，未宣称物理回收）。固定模块编辑权限为空，未篡改源码制造忙循环/输出溢出；运行中 deadline 和 64 KiB 输出溢出保留共享 Runner 的 errgroup 真实回归，固定样例专属覆盖为实际加载 deadline、编译取消、原身份重跑、资源损坏与历史恢复。原正向、负向 CI 自动发现新增测试，不删减既有门禁。[PR #60 正式退出回执](https://github.com/bruceblink/forgelab/pull/60#issuecomment-7645198795)：准确主线 84bbd7ba33820ee8a89ebb74781abaea32482338 / Tree 6cf083c9b76cafe6f1790a1641b1512cd30ab746，PR/main 各五项作业成功，真实 Guest 14/14、正向 30/30、负向 14/14、固定生命周期和双实验离线复验通过。G5.2 正式 PASS，进入 G5.3 Stage 01。不将跨格式更新、跨标签全局互斥、固定实验人为输出溢出或固定测试进程繁忙 deadline 宣称为已验收。

G5.3 第一增量：[Stage 01 固定源码准入与私有制品](docs/audits/g5-stage01-admission-20261212.md)。复用 G2 源码审计器与 G3 Module Builder，核对固定 checkout、全部九个文件、Git blob 与 SHA-256；私有三候选 corpus 从源重建，原有两实验身份保持不变，Stage 01 完整验证摘要与 G3 记录一致。新增五项本地测试通过；本地 Python 3.14.4 非冻结 3.14.11，正式 CI 须按冻结环境复验。CI 新增精确上游 commit 获取与测试，不降低现有门禁。产品 catalog、Runner v2、UI、静态发布不变。[PR #61 正式退出回执](https://github.com/bruceblink/forgelab/pull/61#issuecomment-7650680038)：准确主线 b6d55b10a504ea42c6a25b07064bde269ec036d1 / Tree 2ed8c82357e4b3939853b340633cd82957525968，PR/main 各五项作业通过，冻结 Python 3.14.11 下新增准入回归 5/5。G5.3.1 PASS。

G5.3 第二增量：[Stage 01 正式产品注册候选](docs/audits/g5-stage01-registration-20261212.md) / [机器记录](docs/audits/g5-stage01-registration-20261212.json)。三实验产品 Registry、固定源码及独立 MIT notice、真实产品工作区、Guest 19/19、离线三实验真实运行与两固定缓存损坏拒绝完成本地验证；源码准入 6/6、Web 46/46、制品集合 7/7、离线 6/6、静态构建通过。[PR #62 正式退出回执](https://github.com/bruceblink/forgelab/pull/62#issuecomment-7652039984)：准确主线 765f8ebe4866814bc6cf8dcd519bacd7ee45b576 / Tree 5610ea66241d79cf2af646c8d3d09085a57ef648；PR/main 各五项作业通过，冻结环境下源码准入 6/6、真实 Guest 19/19、产品 30/30、负向 14/14、三实验离线及完整 HTTP 回归通过。Stage 01 主线离线 14346ms、3 编译单元/1 目标/2 检查全部通过；无应用网络请求或成功网络响应。G5.3 正式 PASS。

G5.4 第一增量：[Stage 05 固定源码准入与私有制品](docs/audits/g5-stage05-admission-20261212.md) / [机器记录](docs/audits/g5-stage05-admission-20261212.json)。复用 Stage 01 的准入与构建逻辑；仅允许两个已审核数据库快照，核查 Stage 05 全部 38 个文件，其中 23 个构建输入、15 个审计排除项（含历史 WAL helper）。从源码实际构建四候选，已有三实验身份不变，Stage 05 完整摘要匹配 G3 审计，新增回归 6/6。正式三实验 catalog 与 Runner 契约保持不变。[PR #63 正式退出回执](https://github.com/bruceblink/forgelab/pull/63#issuecomment-7662142974)：准确主线 d605b6185a4e6de7d369f7b7f68ecc0c11bc9e49 / Tree fb2e9fcb94e659d068e7bc262e5262bb3132d9a8；PR/main 各五项作业通过，冻结 Python 3.14.11 源码准入 6/6，G5.4.1 PASS。

G5.4 第二增量：[Stage 05 真实私有 Guest 预验收](docs/audits/g5-stage05-private-guest-20261213.md) / [机器记录](docs/audits/g5-stage05-private-guest-20261213.json)。本地真实 Chromium/Unkernel 五项通过；两次完整运行各 21 编译单元、7 测试目标、47 检查，耗时 96513ms/94673ms，编译及测试二进制摘要一致。实际产品 Worker 拒绝未注册 Stage 05，篡改、编译取消、恢复均符合契约。产品 Registry 仍为三项，原有制品集合测试 7/7。正式 CI 从固定源码重建四候选并保留原有全部门禁。[PR #64 正式退出回执](https://github.com/bruceblink/forgelab/pull/64#issuecomment-7666033286)：准确主线 0c2334f5e50fa5c1f3deb1375fb418d05f3e4472 / Tree 21572cf6da7d5e80e6d4c9d6d355592366caf051；集成 PR/main 各五项作业通过，主线两次私有 Guest 77340ms/78606ms，均 47/47，原有产品及离线矩阵通过。G5.4.2 PASS。

G5.4 第三增量：[Stage 05 正式产品注册候选](docs/audits/g5-stage05-registration-20261213.md) / [机器记录](docs/audits/g5-stage05-registration-20261213.json)。本地四实验 Registry、原有三身份不变、Web 46/46、制品集合 7/7、实际产品 Guest 5/5、四工作区 1/1、离线集合 6/6、实际 Stage 05 加载期限及重跑 1/1；四实验实际离线运行全部 exit 0，Stage 05 47 检查通过。三个固定缓存负例均拒绝，无应用资源网络回退。新增完整产品生命周期矩阵；现有运行时契约与预算不变。[PR #66 正式退出回执](https://github.com/bruceblink/forgelab/pull/66#issuecomment-7668655191)：准确主线 d66495d7a5d28dbf45436bb61d842c623bff3995 / Tree 4e08f12c6b81db57a4c92b451ee0f88ab173357b；PR/main 各五项作业通过，正向 33/33、负向 17/17、原 Guest 19/19、Stage 05 Guest 5/5，四实验离线和生命周期通过。Stage 05 主线完整运行 73845ms/76379ms、工作区 73489ms、离线 74502ms，均 47/47；离线 56 文件/120017723 bytes、17 个 Manifest/chunk 资源、0 应用请求/0 成功响应、19 个被阻断更新探测。G5.4.3 / G5.4 / G5 技术退出 PASS。

退出：首批实验实际共享同一 Builder/Runner，真实浏览器矩阵全部通过。

### G6 — 原子切换与平台核心冻结

退役活动旧执行路径，确认单一 Registry、唯一协议和统一预算；历史结果只读，版本缓存不混用。核对现有离线、鉴权和实际发布边界：不新增产品功能，不降低来源/制品完整性、Access 或权限门禁；许可证与对应源码分发法律风险按负责人决议记录，不作为独立内部门禁。当前生产版本和发布授权仍须实际核对；核心验收不是部署授权。

**G6.1 候选：注册声明与展示数据分离。** [实施与本地证据](docs/audits/g6-reviewed-declarations-20261213.md)。新建 experiments/product-registry.json 作为唯一已审核产品构建选择和展示元数据声明，引用历史候选摘要/参考编辑证据；构建期校验固定来源、身份、重复项、路径及权限，运行时仍仅信任原生成 Registry。四个已验收实验的生成 Registry 完整字节不变；本地 Node 5/5、真实制品集合 7/7、Web 46/46、TypeScript/静态构建、真实 Chromium 展示 1/1 通过。待完整 PR/main CI 及审查。该增量仅解除暂存选择和展示的硬编码；来源准入与源码获取、静态来源/notice 约束、其余产品特定代码与测试仍需收敛。不得提前冻结核心，不启动 B。

**G6 源码选择增量（已验收，PASS）。** 产品构建通过同一已审核声明解析器选择固定 go-sqldb 输入、获取精确 commit，并要求完整 checkout 集合；继续核对 Git tree、逐文件来源和历史 G3 候选身份。保留 G5 历史私有回放接口，不新增产品实验、不改变生成 Registry 或 Runner。[PR #68 最终主线回执](https://github.com/bruceblink/forgelab/pull/68#issuecomment-7670988212) 确认 Rebase 合并后准确主线 `2146f17230366db38d7d7d5aed676533e24497a7` 的原五项 CI 全部通过，真实四候选身份保持、产品34/34、重复负向17/17及完整HTTP离线验收通过。本地 Sprite 传输故障未取得本地复验证据，正式远端 CI 已完成。不据此宣告 CORE_FROZEN。G2 历史 inventory 路径、两种本地 module 准入、静态来源与 notice 仍待通用化。

**CI 独立优化（2026-12-13，PASS）。** 按负责人指令优先收敛重复构建/测试与触发范围，依据 [CI 策略与基线](docs/ci-policy.md) 验收，不改变 G6 退出条件、Runner 或冻结环境。当前候选将原正向全量 suite 与重复负向子集收敛为一次不带过滤的全量 suite，保留所有独立 Guest、契约、工作区、离线和静态检查。PR 只存 inventory、main push 保留完整静态制品；[PR #69 最终主线回执](https://github.com/bruceblink/forgelab/pull/69#issuecomment-7673178298) 确认准确主线四项作业及完整静态归档通过。主线实际累计1309秒，旧基线2448秒（实际差1139秒，非稳定节省率）。文档路径和取消事件行为仅配置审查。

**G6 来源清单绑定增量（PASS）。** 产品声明内部 schema_version 2 绑定四个历史来源 inventory 的相对路径及原始 SHA-256；JS 解析、Python 准入及暂存 Manifest 的 provenance/origin.json 身份一致，保留历史证据原字节和现有制品身份。保留 G3 私有回放接口及两种历史本地 module 材料化适配器，不宣称任意新 module 准入完成。新增路径、符号链接、字节摘要及来源身份拒绝回归；[PR #70 最终主线验收](https://github.com/bruceblink/forgelab/pull/70#issuecomment-7674448314) 已确认准确合并主线 `fff3d2a077a7f511a4048b5b9e6270cb8f28d5f9` 四项 CI 与真实四候选身份保持、完整离线、静态归档均通过。

**G6 材料化与固定依赖声明增量（PASS）。** 产品声明内部 schema_version 3 增加受限材料化类型与依赖归档摘要，产品本地 module 选择不再绑定固定实验 ID；通用固定模块路径/完整 inventory 验证与私有材料化，保留 errgroup 历史适配器及旧回放接口。Builder 接收准确依赖映射，拒绝缺失/额外/冲突/篡改，暂存比对实际 Manifest 依赖集合。[PR #71 最终主线验收](https://github.com/bruceblink/forgelab/pull/71#issuecomment-7675299570) 确认准确主线四项 CI、原四制品身份及完整离线通过。新本地 module 的独立 Git 来源与真实端到端验收仍待完成。

**G6 依赖归档获取增量（PASS）。** 产品构建由唯一产品声明导出确定性依赖集合，按固定 HTTPS Go proxy 获取精确版本；本地覆盖严格核对完整集合与 SHA-256，拒绝缺失、额外、冲突和符号链接。Builder 与安装器重新验证归档集合，历史 positional x/sync 接口保留，现有固定 notices 集合仍 fail closed。新增专项测试9/9、本地真实 HTTPS 下载26990字节及22 ZIP成员验证通过；本地 Python3.14.4，完整源码重建尝试未取得结果。[PR #72 最终主线验收](https://github.com/bruceblink/forgelab/pull/72#issuecomment-7676880875) 确认准确合并主线四项 CI、真实四候选及原身份、完整离线和静态归档通过。

**G6 Runner notices 声明与静态闭包增量（PASS）。** 使用 experiments/runner-notices.json 声明固定 Go 归档、全部已审核依赖归档与外部源码许可覆盖，JS 解析器为安装器和静态验证器提供同一严格计划。五份既有 notice 原字节保持，外部源码 commit 与后置许可记录、Git blob、原始摘要绑定。新增 JS 6/6、Python 真实归档及合成第二依赖 5/5、本地既有四候选静态目录与 Pages 隔离预览回归1/1通过。保持原 opensource.txt 文本，验证其准确 notice 和外部源码引用；后续还需完整产品源码索引生成、独立 Git 来源认证与真实新增模块验收。[PR #73 最终主线验收](https://github.com/bruceblink/forgelab/pull/73#issuecomment-7685021229) 确认准确合并主线四项 CI、原四候选与五份许可证原摘要、完整离线及静态归档通过。

**G6 完整产品源码索引增量（PASS）。** 产品声明内部 schema_version 4 显式绑定历史 errgroup origin_root（必须与固定适配器一致）；完整 opensource.txt 由可信安装器按审核产品/notice 声明、固定环境锁和 Unkernel 来源证据确定性生成，作为同一安装事务内的生成文件，移除旧手工清单。索引覆盖全部已审核实验 commit/tree、准确模块路径、inventory/Manifest/artifact/base module 摘要、依赖及后置许可来源；静态验证器比较完整字节、编译 Registry 与真实制品身份。原制品与五份 notice 原摘要保持；索引字节变化将改变静态及离线 release 身份，不能复用旧验收。新增 JS5/5（连同既有声明/notice 共21/21）、历史路径拒绝 Python1/1、本地真实已验收 corpus 暂存/安装、53文件静态目录、Pages preview1/1（含索引篡改拒绝）通过。[PR #74 最终主线验收](https://github.com/bruceblink/forgelab/pull/74#issuecomment-7687477591) 确认准确主线 d33e7fcd6b1c17a3a4e94307ce78d6d3165fe1d4 四项 CI、原四制品及五份 notice 原身份、53 个静态文件完整归档复验与新离线身份通过。独立 Git 来源认证及新模块真实端到端验收仍需后续增量；不提前 CORE_FROZEN。

**G6 独立 Git 对象来源证明增量（PASS）。** [实施范围与本地证据](docs/audits/g6-git-source-proof-20261214.md)。在共同材料化入口重新读取并计算固定 commit、root tree、模块子树及全部普通 blob 的 Git 对象摘要，与审核 inventory 的路径、字节数、SHA-256 及已有 mode/blob 绑定；拒绝伪造 commit/tree、增删文件、错误内容、符号链接和替换引用。浅克隆缺少历史 commit 时，只向固定仓库获取准确 commit 至临时 bare 对象库，完整验证后删除临时库，不修改调用方 checkout。历史 errgroup 派生与原始 blob、普通本地模块与实际工作区、数据库全树与既有 clean checkout 同时绑定。专项9/9、真实历史两子树16/16及9/9、真实数据库准入9/9及38/38、实际 GitHub HTTPS 浅克隆获取2/2、Stage 01/05 非全量重建回归5/5与12/12通过；本地非冻结 Node/Python 版本，完整四候选制品重建、PR/main 全量 CI、静态与离线复验均已通过，见最终核查。无新实验注册；Git 对象内容证明不等于签名认证或远端所有权证明。

**G6 第五项独立模块产品候选（技术验收通过）：** [实际产品候选验收](docs/audits/g6-sample-summary-product-candidate-20261226.md)；仅增加 sample-summary v2，原四项身份、固定核心、私有 v1 回放及实际验收条件保持。PR #85 Rebase 合并至准确主线 `68db5915457c3741e5c1b98ad5bda28f3a7c8511`；[CI](https://github.com/bruceblink/forgelab/actions/runs/51930345620) 三项及 [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/51930345645) 全部成功。独立下载完整 artifact 17906486115，ZIP SHA-256 `fd33e61548a789fd062db4728f4cd038c1475bf8b4f93ae1c2208ae5a39bca1f`；57 个实际静态文件共 144217878 字节、全部逐文件摘要及闭包一致，inventory SHA-256 `75e5fc4316dd6c1fcbe727b312f12e23da3ad76d9006af965f06bb75b3877db2` 与 PR inventory 原字节相等。G6 剩余核心冻结和 Release 技术门禁继续按顺序推进；未授权部署或发布。

**G6 核心文件清单与变更范围检查（候选）：** [核心与范围约定](docs/core-inventory.md)，固定共享源码、资源、测试与 CI 的准确 Git 文件清单和原始字节 SHA-256；普通实验路径与声明数据、追加证据、独立研究、说明文档分别约束。增加现有 contract-reference 的实际检查及真实临时 Git 仓库回归；待准确 PR/main CI 与完整静态/离线复验。Release 签名、来源证明、Tag 与部署授权机制仍待独立落实；不宣称 CORE_FROZEN。

**G6 剩余退出顺序（唯一活动主线）：**

1. 用一个独立新 module 验证通用准入闭环：审核固定 Git 来源、完整 inventory、依赖/notice、材料化及 Builder 输出，并以准确产品入口构建；不得沿用四个历史候选的专用适配结果作为通用性证明。
2. 对该 module 做真实 Unkernel Guest、Worker/工作区、离线静态分发和结果校验端到端验收，同时验证不同版本来源与缓存隔离。未满足 Guest 来源与发布闭包时保持研究候选，不注册。
3. 固定核心文件清单与 SHA-256，验收 CI 对核心文件摘要和 PR 变更范围的拒绝/允许边界；将 Release 规范中的版本、签名/证明、Tag 唯一性、静态制品 inventory 与部署授权门禁落实到准确提交。
4. 在准确主线完成独立审查、全部 CI、静态归档和离线/Guest 复验后，记录 CORE_FROZEN 绑定的 SHA 与证据。任何来源索引、静态或离线身份变化均重新验收。此前不进入 B、不正式发布、不部署。

最后生成固定核心文件清单及 SHA-256、版本化验收证据和 CI 路径边界检查；对照首批实验及两种独立 module 证明新增实验无需改核心。将 CORE_FROZEN 记录绑定确切提交和全量 CI，完成审查与 Rebase 合并。未达到全部条件不得进入 B；不使用旧诊断、模拟、仅文档或纯合成测试替代。

## 4. F：产品化前端 VNext（2026-12-26 用户新决策）

只重新设计浏览器产品壳。旧 UI 作为回归基线保留；现有运行时、Go/Unkernel、Manifest、生成 Registry、Module Builder、Worker、预算与真实验收门禁不降低。新候选静态应用先在同仓库隔离目录（候选 `web-next/`）开发，不另建远程仓库、不修改生产 Pages 入口。全部产品设计以 [DESIGN.md](DESIGN.md) 为准。

- F0 设计冻结（当前可进行）：完成真实用例盘点、产品 IA、Home/Catalog/Workspace/Evidence/Environment/Access 的功能范围和失败状态，交付原创高保真视觉原型（浅/深、宽/窄），用户检视后冻结视觉和功能边界。仅合成与设计，不修改执行核心，不代表真实功能完成。
- F1 技术架构与候选前端：A/G6 技术核心通过后，评估并固定前端框架和依赖锁；建立新 UI shell、组件与路由，使用类型化的接口消费现有 product wiring。把现有工作区/运行/存储/授权的实际契约提取为可测适配，不另实现执行器或直接写真实用户历史。独立构建、离线和访问边界；初期合成。完成条件：隔离候选、框架 ADR、组件/键盘/路由/接口契约测试。
- F2 真实运行/研究工作流：逐条接入当前真实 Registry 和 Supervisor、授权编辑、保存、取消、真实输出、证据与历史/迁移；实现目录、环境诊断、访问控制与用户可理解的失败恢复；四个既有已准入实验全部保持真实正反向验收。同版/跨版身份隔离、旧结果回读与数据回滚；不创建伪造运行指标。
- F3 完整产品验收：真实浏览器、窄宽/缩放/明暗/无障碍、性能与资源、错误/偏好/状态恢复；真实 Guest 全量、授权、静态资源、license/source、HTTPS/COOP/COEP、Service Worker 离线、真实登录与拒绝边界。新 UI 发行身份与缓存版本不可照搬旧制品；核心摘要若涉及新适配文件，按独立范围审查与全量 CI 记录新准确冻结身份，不降低 G6。
- F4 原子切换：用户确认设计与所有适用验收后，更新默认前端发布入口；独立受保护预览先测新候选，以实际静态归档和运行证据验证发布及旧版本回退。保留原发布和数据，未授权不触发正式部署。F 与 A 完整关闭后再进入 B。

## 4.1 B：冻结后的唯一日常开发路线

按顺序增加实验，不再推进平台功能路线：

1. DBL 固定实验：Stage 01 Memory KV → Stage 02 B+Tree → Stage 03 Pager/Cache → Stage 04 WAL/Durable KV → Stage 05 Table/Schema/Codec。复用已经真实验收的试点。
2. DBL 授权可编辑版本与 Stage 06+：仅在前一阶段通过后，使用同一冻结契约。go-sqldb 由对应实验任务驱动，不另设平行实现路线。
3. DBR-01 与 DBR-02：在现有能力内完成公平对照、采样、正确性和原始证据；不把 tmpfs 语义解释成物理断电耐久性。
4. 其他已登记 Go 系统工程实验（并发、数据库、性能与网络）：按准入条件逐项转化。TCP/QUIC 如缺现有 Unkernel 网络能力，标记 BLOCKED，不为它改平台或使用宿主替代执行。
5. 持续登记新实验，逐项审查、开发、真实验收及合并。

每个实验必须使用冻结的运行环境。实验可以拥有自己的固定 Go module 依赖、fixture、教学源码、检查和报告，但不得改变共享 Node/pnpm 依赖、Go/Unkernel 版本、资源预算、Runner、协议、构建算法、共享 UI 或存储格式。正式注册必须通过来源、完整源码/依赖、真实 Guest、资源及结果校验，并保留许可及法律风险记录。不能满足条件的课题只保留研究原型。详见 [实验准入](experiments/README.md)。

实验 PR 只修改该实验目录、必要的声明式目录/Registry 输入及由固定构建器生成的制品与证据。G6 后 CI 检查实际核心文件摘要和变更范围。仅安全、正确性或已验证的环境不可用问题允许独立维护 PR；必要版本变更必须形成新冻结身份并重新完成全量验收，不作为实验 PR 的例外绕行。正常版本升级、功能扩张与商业化不再是例行任务。

## 5. 交付与状态纪律

**现行研发责任（2026-12-10，负责人新决议）。** 项目负责人明确：“dot目前只是协同开发，解除这个阻塞”。当前主线开发会话负责组织 ForgeLab 的实施、测试、验收、代码审查和合并；dot 为协同开发者，不再是唯一运行时代码写入者。此决议替代历史独占研发安排，解除等待 dot 接收回执、私有任务状态或工作树移交的阻塞，详见 [Issue #46 负责人决议](https://github.com/bruceblink/forgelab/issues/46#issuecomment-7576813114)。不要求 dot 停止全部协同活动，也不宣称已核实其不可见私有状态。

**PR #75 最终核查（2026-12-14）：** Rebase 合并至 516a2d9d3279f794b619b6b12f6841ae6ff2ca35 / Tree 1b0701198e871ffe2514aca2ed76c4343240e7cf；[CI](https://github.com/bruceblink/forgelab/actions/runs/49224007069) 及 [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/49224007082) 四项通过，四候选 12 个身份摘要、五份 notice 摘要一致，完整离线及工作区验收通过，静态归档 16722349493。G6 仍为 PARTIAL，不宣告 CORE_FROZEN。

**非竞争性联合安全维护：** Keystone Phoenix 联合认证维护（2026-12-14，PR #76 已合并）：服务端 [PR #57](https://github.com/bruceblink/keystone-phoenix/pull/57) 已合并至 ce9b09a18b0eff2b07bc498be93f9e65a7d2c7d0，[CI](https://github.com/bruceblink/keystone-phoenix/actions/runs/49223748943) 测试及 Fly.io 部署成功。ForgeLab 消费端仅在桥接和新鲜 REST 能力校验成功后发布认证状态；503、403、401、超时及非法响应清除令牌、角色和权益，区分不可用与正常退出；绑定消息来源窗口与请求代次，禁止迟到响应恢复旧权限。令牌到期清理、管理员视图退出及重试状态已接入。恢复工作区实际认证专项 27/27、Web 72 通过/1 项缺少产品制品而跳过、TypeScript 通过、真实 Chromium 159.0.8154.6 模拟 HTTPS 跨来源回归 1/1。Node 24.22.1 非冻结 24.22.3，完整远端 PR 门禁通过；不等于生产双站点登录、Cookie 或跨站部署验收。未改 Runner、合同、Go/Unkernel 冻结环境、依赖锁及部署配置。

**PR #76 合并记录：** 准确候选 c619b2955a95077283f6bbda9f34b9fac21ddb47、Tree 735612b3cbce2451d540ab63fd71c3dc58508cac，[CI 49229168903](https://github.com/bruceblink/forgelab/actions/runs/49229168903) / [Browser Runtime 49229168881](https://github.com/bruceblink/forgelab/actions/runs/49229168881) 四项通过；73 项带制品 Web、35 项浏览器，四候选 12 个摘要及五份 notices 一致，PR inventory 16726705085。合并至 4137a51fbbdfeeab708513495b133879cd6d2884，源分支已删除；[主线 CI 49275404424](https://github.com/bruceblink/forgelab/actions/runs/49275404424) 三项通过，[Browser Runtime 49275404463](https://github.com/bruceblink/forgelab/actions/runs/49275404463) 以最终结果为准；G6 PARTIAL。服务端 [Keystone PR #58](https://github.com/bruceblink/keystone-phoenix/pull/58) 已合并，主线 [CI 49275436984](https://github.com/bruceblink/keystone-phoenix/actions/runs/49275436984) 测试及部署成功。

**联合 POST 注销迁移（PR #77 已合并，生产联调仍待完成）：** 客户端使用 credentials:include 的 JSON POST `/forgelab/session/logout`，严格校验响应，5 秒超时终止请求、拒绝重定向、失败不回退 GET；503 保持未确认注销并允许重试。新增 12 项客户端回归；认证专项 39/39、Web 85/85、全量浏览器 36/36、四候选 12 个身份与五份 notice 摘要保持一致，Guest、工作区、离线和 Pages preview 通过。精确合并验收见 [PR #77 回执](https://github.com/bruceblink/forgelab/pull/77#issuecomment-7701250683)：候选 `d3003cd8f2b8031c10a94da841b79b73837b6e0b`，PR CI/Browser Runtime 四项通过；准确上一 main 四项通过并归档静态制品。Keystone PR #59 已合并、准确主线测试与部署成功；正式 dash 域无凭据探针验证允许来源 OPTIONS/POST、拒绝非允许来源及不可信来源旧 GET。尚未验证用户真实 Cookie 与 COOP/COEP 双站点联调；不触发 ForgeLab 新生产部署、不删除旧 GET，也不因此关闭 G6。

**研究归档（PR #78 已合并，非产品实验）：** 2026-12-16 将 LibreDesk Go 规则引擎可靠性研究包放入 `research/libredesk-rule-reliability/`。PR #78 精确头的 Web、native-reference、contract-reference、Browser Runtime 门禁通过；只归档既有研究源码、设计和日志，不代表冻结 Go 1.27.4 复跑或真实 Guest 验收，不进入 Registry、不改变 G6 或 B 的顺序。未来若转成产品实验，仍须从实验准入与完整真实验收重新开始。

WIP=1 约束唯一活动主线实施主题及集成 PR，不限制已协调的非竞争性协同贡献。每次写入前核对实际 main、开放 PR、分支、自己的工作树及可观察的在途变更；若发现同一实现任务或文件存在实际竞争写入，先协调冲突或暂避相应修改。无实际冲突证据时直接推进，不设额外交接门禁。仅保留一个活动 Runner、一个执行契约及一个集成路径。

2026-12-11 负责人明确不再依赖 Codex 进行代码审查。当前主线开发会话进行独立审查，保留现有技术验收和 CI 门禁。

Designed、Implemented、Verified（范围/证据）、Merged、Released 分开记录。单主题独立 PR、实际验收、CI/审查、Rebase Merge、删除已合并源分支（须有实际权限）；不直接写 main，不绕过门禁，不重写历史。未经授权不部署或发布，不扩大公开分发；非发布 PR 沿用 [CF-Pages-Skip]；GitHub CI 按 [CI 策略](docs/ci-policy.md) 仅对明确列出的纯说明文档/示意图变更豁免自动运行。所有技术、审计、发布治理及未知路径必须完整验收；文档豁免不是技术 PASS。

当前只处理 G6 的下一个未闭合门禁；B 保持暂停。后续计划更新只记录事实进度、阻塞与实验顺序，不新增并行平台路线。

## 6. Release 治理（2026-12-13）

[Release 规范](docs/release.md) 为唯一发布流程，[CHANGELOG](CHANGELOG.md) 为版本变更记录，[部署手册](docs/cloudflare.md) 为 Cloudflare Pages 操作与回滚说明。发布治理为非竞争性文档任务，不改变 G5.4 → G6 → B 的实施顺序、运行契约或平台冻结范围。

G6 退出前不得发布首个正式产品版本。G6 中落实发布门禁的技术实现与验收（准确 main SHA 的全部 CI 作业、静态制品 inventory、版本与签名/证明、Tag 唯一性、授权和部署边界；必要的保护规则经授权启用）。文档规范本身不等同自动化门禁，不降低已有阶段验收。版本准备作为独立 PR，保留 [CF-Pages-Skip]；合并后须以准确 main SHA 的 push CI 验收，再创建不可移动的正式 Tag。静态交付不引入 OCI 镜像；如经明确架构决策引入镜像，必须追加不可变 digest、签名与运行验收。

发布记录分别标记 PREPARING、CI_VERIFIED、TAGGED、ASSETS_VERIFIED、RELEASED 与 DEPLOYED；失败或缺失证据即 BLOCKED。GitHub Release 与实际 Pages 部署分离，生产配置/权限/实际验收和回滚均须独立核验。首次正式版本号尚未选择，不以历史部署、开发进度或未发布日志推断已发布版本。
