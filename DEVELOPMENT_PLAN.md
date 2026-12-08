# ForgeLab 线性开发计划：平台冻结与实验扩展

现行计划，2026-12-08。此文件是唯一活动开发计划；[统一 Runner Contract](runner/contract/contract.md) 是唯一执行语义来源，[目标架构](docs/design.md) 定义模块职责。旧的八阶段计划保留在 [PR #36 合并基线](https://github.com/bruceblink/forgelab/blob/d93b0d4cd7419fa01da32609280489ad970e37a5/DEVELOPMENT_PLAN.md)，不再作为平行开发路线。

## 1. 最终产品与开发边界

ForgeLab 是浏览器原生、Local-first 的系统工程实验工作台。用户阅读实验、编辑授权源码、在真实 Unkernel Guest 内编译、链接和测试完整 Go module，查看结构化证据并复跑。

只保留两个连续的开发时期：

- A：一次性完成平台基础闭环，冻结环境和平台核心。
- B：只增加或扩展实验内容，复用固定 Module Builder、Registry、Runner、工作台和证据格式。

WIP=1。A 未验收前不启动 B 的实验扩展。B 不再维护通用平台功能路线。Rust/Java/Elixir、商业化、大规模 UI 重构、远程执行、容器池、API/数据库/消息队列、多 Guest/虚拟网络/快照等扩张从活动计划移除。已有研究与设计保留，不因冻结而删除。只有新的明确架构决策才能重新进入平台扩展期。

## 2. 当前事实与冻结状态

- 本轮参考主线：`3205d8542384d804f252e2e35ea14038486ba919`。PR #35、#36、#38、#39、#40 已合并；[合并后 CI](https://github.com/bruceblink/forgelab/actions/runs/48012125614) 与 [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/48012125623) 通过，核查时开放 PR 0、远端仅 main。PR #40 遗留 [P1 解压关闭路径问题](https://github.com/bruceblink/forgelab/pull/40#discussion_r4838763670) 由本轮 G1 专项补丁处理；不因已合并或 CI 通过而忽略审查发现。
- [Issue #37](https://github.com/bruceblink/forgelab/issues/37) 的候选源码覆盖缺陷已由 PR #38 修复并关闭。历史 176 项 G1 证据与旧摘要保持不变；PR #38 的 182 项回归及环境验证已通过。
- 环境锁：[runner/platform-environment.lock.json](runner/platform-environment.lock.json)，身份 `forgelab-go-arm64-20261207`，状态 ENVIRONMENT_PINNED。版本与依赖锁已纳入主线，合并后 CI 全绿。本地旧离线 Cache.put NetworkError 根因仍待核验，保留于 G5/G6；不等同生产离线发布验收。
- 平台核心尚未冻结：G0 技术验收及项目负责人交接确认已通过（Issue #41 已关闭），G1 仍是候选验证组件，G2–G6 未闭合。现行旧运行时仍有固定二进制、固定检查、实验专用编译配方及不同 Guest 内存模式。不得把历史绿色 CI、研究诊断或环境锁通过当成 v2 产品验收。
- DBL-0 证据闭包未完成；go-sqldb Stage 01/05 未完成 v2 注册。PR #32 的 SQLite 宿主机探索、#33 Guest 诊断、#34 DBR-01 原型均为历史研究证据。DBR-01 修复 source ID 前的原始日志只绑定旧源码。DBR-02 未实施，TCP/QUIC 600 次正式 Guest 矩阵未执行。统一保留在研究储备。

冻结分两层：ENVIRONMENT_PINNED（版本和配置锁入主线、CI 通过）与 CORE_FROZEN（G6 真实平台验收完成）。这两者不得互相代替。

## 3. A：一次性平台闭环

### G0 — 对齐基线与冻结环境

收敛计划、架构和实验范围；固定内核、Go 工具链、构建/验证版本、依赖锁和目标预算；冻结普通 PR 中的环境锁字节。核对实际主线、PR、验收证据和唯一运行时代码写入者。允许独立的契约/证据/构建治理变更，不启动第二个活动运行时实现。

当前环境基线：Unkernel v0.3.0-261129-61519ce；Go 1.27.4、linux/arm64、GOARM64=v8.0、CGO_ENABLED=0；Node.js 24.22.3、pnpm 12.24.0；Playwright JS 1.65.1、Chromium 159.0.8154.6/revision 1255；CI Python 3.13.18（契约复核）、3.12.16（离线测试）。构建主机与用户 Guest 分开；GitHub Actions 的 Linux 构建主机不是 ForgeLab 的用户执行后端。确切摘要与校验脚本见 [环境锁说明](docs/platform-environment.md)。

退出：锁文件及检查合并，CI 通过，来源与当前研发责任明确；不得标记未核验的 dot 状态为已交接。

**G0 验收记录（2026-12-08）：PASS / OWNER-CONFIRMED。** 环境冻结验收及主线 CI 已通过；项目负责人明确确认 dot 已接手，[Issue #41 交接记录](https://github.com/bruceblink/forgelab/issues/41#issuecomment-7508001088) 已记录并关闭。此为负责人确认，不是对 dot 私有任务 ID、执行环境或工作树的独立认证。dot 仍为唯一活动 Runner 研发主体；实际写入前必须核对自己的执行环境、精确 main/PR、所有权及在途写入，不启动竞争性实现。此项持续写入前检查不扩大 G0 技术冻结范围。


### G1 — 完成唯一契约组件

保留已有三份 Schema、FL-CJSON-1、严格解析、身份/依赖图/配方校验和错误映射。原始完整评审包不可恢复的部分，使用新身份的独立候选向量，经审查明确替代范围，不改写历史摘要。关闭 Issue #37 及剩余覆盖缺口；可信 Go 元数据尚未证明的未引用源码必须拒绝。完成生产校验组件的接口、完整固定向量与 CI，不另写执行协议。

退出：候选替代范围确认、完整契约与生产验证组件可复核，旧协议拒绝；运行时的实际统一接线及故障证据在 G4/G5 验收。G1 不以单个候选 PR 合并判定关闭。

当前实施增量：PR #39 的注册结果/原始字节证据与退出码校验已合并；本轮补齐 gzip/TAR 制品完整性、安全成员枚举、文件预算、原始文件摘要及配方一致性，修复合并后 COMPILE_SYNTAX 证据缺陷。固定 Node 341/341、Chromium 制品检查 61/61（含 68 次拒绝后复跑）、环境 11/11、独立 Python/Go 复核通过。PR #40 首次取消处理已经合并，但复审仍报告 P1。后续专项补丁移除自定义 pull/enqueue 和 pipeTo 取消路径；使用单一显式 decoder writer，拒绝后停止输入并排空已提交数据，等待写入结束再释放读写锁。真实原生流观测回归旧版本失败、新版本通过；不声称复现未捕获异常本身。最终接口审查补齐目录祖先大小写冲突、Registry/制品先于依赖图的门禁顺序，以及编辑后展开预算；Go 标准库重新打包 4/4 已纳入复跑和 CI。新增 [制品证据](runner/contract/vectors/g1-artifact-review-20261208/README.md) 和 [替代范围矩阵](runner/contract/vectors/g1-replacement-coverage.md)。实际合并状态以对应 PR 为准。未修改活动 Runner、共享依赖或环境锁。

下一唯一任务：完成 P1 专项补丁的确切提交 CI、审查及合并，关闭对应缺陷后确认 G1 候选替代范围、固定 packing profile 和接口的最终验收。权威契约已明确允许经审查的新候选替代不可恢复部分；原件历史摘要不变。G0 已按负责人确认闭环；保留实际写入前的单写入者核查。不把合成数据校验、Node/Chromium 回归或 CI 绿灯解释为真实 Guest 验收。实际 Go 元数据/来源按 G2/G3，真实执行证据按 G4/G5。G1 关闭前不进入 G2。

### G2 — 固定首批实验来源与构建证据

完成 errgroup provenance 与 DBL-0；以 go-sqldb 为数据库实现/教学唯一事实来源，验证固定 commit/tree、Go 1.27.4 活动文件与排除原因、全部测试变体、历史 WAL/hex、依赖及许可证。不能从文件名或声明推断不活动源码；合法排除须有可信构建证据，不得静默省略。冻结 tag 不移动。

退出：所有首批实验有明确来源、完整输入和许可闭包，缺失项阻塞注册。

### G3 — 完成唯一通用 Module Builder

实现完整 inventory、package/test DAG、固定依赖 archive、真实 Go test recipe、testmain、importcfg/linkcfg、bundle、Manifest 和 Registry 的数据生成。实验自身 package 在 Guest 编译，外部固定依赖/标准库允许预制。无实验专用构建器，无任意动态下载。

退出：同一构建器支持真实多文件、多 package、同包/外部测试；可重建确定性输入身份，预算和篡改负例通过。

### G4 — 完成统一 Runner v2

一条 Host/Worker/Guest/Compiler/Result Validator 管线。所有实验通过固定 module 输入和授权编辑执行；每次新 Guest、实际 compile/link/test、唯一终态、真实退出、取消/deadline、输出预算、清理。移除旧四字段请求、固定预编译执行、单文件、固定 CHECKS 和 fallback。

退出：协议、编译图、资源及证据均接入唯一运行时，正负向测试通过。开发期不得发布新旧混合版本。

### G5 — 完成首批真实验收

严格依次验收 errgroup、独立真实多包样例、DBL-1 Stage 01、Stage 05。保留现有 UI 与 IndexedDB，完成阅读→编辑→运行→故障分析→重跑→保存/导出。覆盖断网、资源损坏、取消、超时、输出上限、清理与缓存身份，记录实际 Chromium、Guest、工具链、制品和运行证据。Stage 05 试点不代表 Stage 02–04 已独立注册。

退出：首批实验实际共享同一 Builder/Runner，真实浏览器矩阵全部通过。

### G6 — 原子切换与平台核心冻结

退役活动旧执行路径，确认单一 Registry、唯一协议和统一预算；历史结果只读，版本缓存不混用。核对现有离线、鉴权和合法发布边界：不新增产品功能，不降低对应源码、许可证、Access 或权限门禁。当前生产版本和发布授权仍须实际核对；核心验收不是部署授权。

最后生成固定核心文件清单及 SHA-256、版本化验收证据和 CI 路径边界检查；对照首批实验及两种独立 module 证明新增实验无需改核心。将 CORE_FROZEN 记录绑定确切提交和全量 CI，完成审查与 Rebase 合并。未达到全部条件不得进入 B；不使用旧诊断、模拟、仅文档或纯合成测试替代。

## 4. B：冻结后的唯一日常开发路线

按顺序增加实验，不再推进平台功能路线：

1. DBL 固定实验：Stage 01 Memory KV → Stage 02 B+Tree → Stage 03 Pager/Cache → Stage 04 WAL/Durable KV → Stage 05 Table/Schema/Codec。复用已经真实验收的试点。
2. DBL 授权可编辑版本与 Stage 06+：仅在前一阶段通过后，使用同一冻结契约。go-sqldb 由对应实验任务驱动，不另设平行实现路线。
3. DBR-01 与 DBR-02：在现有能力内完成公平对照、采样、正确性和原始证据；不把 tmpfs 语义解释成物理断电耐久性。
4. 其他已登记 Go 系统工程实验（并发、数据库、性能与网络）：按准入条件逐项转化。TCP/QUIC 如缺现有 Unkernel 网络能力，标记 BLOCKED，不为它改平台或使用宿主替代执行。
5. 持续登记新实验，逐项审查、开发、真实验收及合并。

每个实验必须使用冻结的运行环境。实验可以拥有自己的固定 Go module 依赖、fixture、教学源码、检查和报告，但不得改变共享 Node/pnpm 依赖、Go/Unkernel 版本、资源预算、Runner、协议、构建算法、共享 UI 或存储格式。正式注册必须通过来源、许可、完整源码/依赖、真实 Guest、资源及结果校验。不能满足条件的课题只保留研究原型。详见 [实验准入](experiments/README.md)。

实验 PR 只修改该实验目录、必要的声明式目录/Registry 输入及由固定构建器生成的制品与证据。G6 后 CI 检查实际核心文件摘要和变更范围。仅安全、正确性或已验证的环境不可用问题允许独立维护 PR；必要版本变更必须形成新冻结身份并重新完成全量验收，不作为实验 PR 的例外绕行。正常版本升级、功能扩张与商业化不再是例行任务。

## 5. 交付与状态纪律

Designed、Implemented、Verified（范围/证据）、Merged、Released 分开记录。dot 为唯一活动运行时代码写入者；不把 GitHub 评论或计划视为已接收。单主题独立 PR、实际验收、CI/审查、Rebase Merge、删除已合并源分支（须有实际权限）；不直接写 main，不绕过门禁，不重写历史。未经授权不部署或发布，不扩大公开分发；非发布 PR 沿用 [CF-Pages-Skip]，不跳过 GitHub CI。

当前只处理 A 的首个未闭合门禁。后续计划更新只记录事实进度、阻塞与实验顺序，不新增并行平台路线。
