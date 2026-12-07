# ForgeLab 线性开发计划

现行计划，2026-12-07。唯一阶段顺序；历史 P/F/DBL/DBR 编号仅用于追踪依赖与证据。协议语义唯一来源：[统一 Runner Contract](runner/contract/contract.md)。目标架构见 [docs/design.md](docs/design.md)。旧路线以 [固定历史提交中的原文](https://github.com/bruceblink/forgelab/blob/935483de34016424a6efdf7d4073358550ab4c15/DEVELOPMENT_PLAN.md) 保留，不再作为活动计划。

## 目标与约束

浏览器原生、Local-first 系统工程实验工作台。用户在浏览器阅读、修改授权源码、真实编译/链接/测试、查看结构化证据、复跑并复盘。Unkernel 是唯一用户执行引擎。Go 1.27.4、linux/arm64、GOARM64=v8.0、CGO_ENABLED=0、单 vCPU；pnpm 12.24.0。继续使用现行契约的 768 MiB/120 秒/64 KiB 预算，不静默放宽。Cloudflare Pages 只分发静态资源，IndexedDB 保存用户本地数据，Keystone Phoenix 管理身份和权益。不部署 API/远程 Runner/容器执行池，不新增运行后端。

当前唯一优先目标：统一 Runner v2 的完整闭环。WIP=1；完成当前门禁后才能实施后续门禁。研究想法只登记，不自动进入活动开发。

## 事实基线（2026-12-07）

- PR #35 已 Rebase 合并至主线 `f746536e02dac467c52ada18977eded59d142cf9`；[PR CI](https://github.com/bruceblink/forgelab/actions/runs/47723691833)、[Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/47723691769) 及两项自动审查完成。线性计划和 G1 基础向量已纳入主线；不代表新版 Runner 验收。

- main: 935483de34016424a6efdf7d4073358550ab4c15；核查时开放 PR 0。常规 CI [47654008562](https://github.com/bruceblink/forgelab/actions/runs/47654008562) 与 Browser Runtime [47654008528](https://github.com/bruceblink/forgelab/actions/runs/47654008528) 通过，验证旧路径，不是 v2 通过。
- PR #12、#25、#34 已合并；#25 兼容式代码仍须替换，不能把合并当成 v2 验收。主线代码仍有固定 CHECKS、旧请求和固定编译 recipe。现有工作台、生命周期与 IndexedDB 是历史基础；新版重新验收。
- PR #32 为历史 SQLite 宿主机探索，#33 为真实 Guest 预编译诊断，#34 为 DBR-01 smoke。#34 后续固定 SQLite source ID；原始 smoke 的源码摘要绑定修复前版本，禁止重写旧摘要或当作修复后运行证明。
- DBL-0 来源闭包未关闭，Stage 01/05 尚未完成统一 Runner 注册验收。go-sqldb 为实现与教学的唯一事实来源。
- 600 次 TCP/QUIC 正式矩阵没有实际 Guest 执行证据。DBR-02 尚未实施。
- 离线、鉴权、第三方对应源码及合法发布门禁仍须按实际 release 核验。当前生产部署身份本轮未核验；历史快照不得冒充最新状态。未授权不得扩大公开分发。

## 线性顺序及退出条件

### 阶段 0 — 基线与研发治理（G0）

对齐当前计划、README、架构、MVP、DBL 和研究范围；固定主线、开放 PR、工具链和当前负责人。实际确认 dot 的任务接收、工作树和单写入者状态。退出：文档对齐 PR 合并，研发所有权无冲突，下一门禁明确。PR #35 文档对齐已合并，当前远端基线已核对；dot 内部状态未核验，G0 未完全关闭。允许不触及活动运行时的独立 G1 规范/证据开发，不启动平行运行时写入者。

### 阶段 1 — 契约和来源闭包（G1 → G2）

G1：导入完整原始固定向量；如果原始评审包不可恢复，必须显式评审新的独立候选向量并记录替代关系，保留原始摘要历史，不能重造旧预期冒充原件。候选 Schema、严格解析、Manifest 关联、图与请求/结果错误映射按契约完成机器校验。现有 20 个固定向量三语言独立复核通过（见 [G1 独立验证](runner/contract/vectors/g1-reference-20261207/README.md)）；这不是生产实现。退出：完整向量与唯一生产 parser/schema/registry/graph 模型实际接入 CI，逐字节摘要与负例全部通过，旧契约拒绝。G1 当前未关闭。

当前 G1 实施增量：新增 [候选机器可读规范与固定向量](runner/contract/vectors/g1-candidate-20261207/README.md)，以新身份独立构造缺失评审材料的候选替代件；原历史摘要保持不变。三份 Schema、严格解析、身份与摘要、结构/图/配方、请求和结果形状校验的本地 Node 测试 176/176 通过，Python 独立校验通过；新增 CI 实际执行检查。下一唯一任务是审查并闭合候选替代范围、补齐生产校验与 Go 元数据/证据边界，确认单写入者责任。G1 不以候选或 CI 绿灯单独判定关闭；G2 尚不启动。

G2：完成 errgroup provenance 与 DBL-0，按固定 commit/tree 核对所有活动源码、依赖、工具链、许可证、原生对照及历史 WAL/hex 输入。禁止移动冻结标签。退出：来源、测试、制品与分发证据可核验且无阻塞，方可注册。G2 依赖 G1。

### 阶段 2 — 通用 Module Builder（G3）

完整 inventory、package/test 变体 DAG、标准库/固定外部 archive、testmain、importcfg/linkcfg、bundle、Manifest、registry。验证完整、独立的多包样例，不裁剪源码或硬编码实验。退出：构建图可重复生成，来源与文件摘要绑定，缺失/损坏/图错误失败关闭，实际制品大小受预算约束。

### 阶段 3 — 统一 Runner（G4）

唯一 Host Supervisor / Worker / Guest / Compiler / Result Validator。所有 module 自有 package Guest 内实际 compile/link/test；固定实验与授权编辑仅为数据差异。废除旧消息、固定预编译执行、单文件与固定 CHECKS 路径。退出：目标管线、严格请求、生命周期、清理和错误映射实际通过验证。迁移工作在开发分支进行，禁止发布新旧混合版本。

### 阶段 4 — 产品垂直切片及原子替换（G5 → G6）

按 errgroup、真实多包内外测试样例、DBL-1 Stage 01、Stage 05 顺序验收。先完成每个独立目标，再测试编辑、资源损坏、断网、取消、deadline、输出限制、清理及复跑，记录真实 Chromium/Guest/工具链/制品和时间资源证据。G6 统一切换，检索并退役活跃旧路径、保持历史结果只读、禁止跨版本缓存混用。退出：统一契约全部首批验收满足，浏览器学习闭环真实可用，审查、CI、Rebase 合并通过。Stage 05 试点不表示 Stage 02–04 已独立注册。

### 阶段 5 — 产品稳定化和合法发布

复用现有 UI、IndexedDB、离线机制及 Keystone；验收版本迁移、运行历史、导入导出、缓存原子更新、断网重启、真实登录/注销/权限撤销、合法 Access 预览、静态资源一致性、对应源码及许可证。安全与合法发布门禁始终有效，不因排在此阶段而延期处理已知风险；未闭合不得扩大公开分发。退出：真实验收及发布授权齐全、可回滚。付费权益后置。

### 阶段 6 — 正式实验体系

DBL-2 按 Stage 01→02→03→04→05 完成独立实验与学习路线，已有合格试点证据复用；再 DBL-3 授权编辑。退出：无需修改 Runner 核心即可注册与运行完整路线。go-sqldb 不另设重复开发节奏。

### 阶段 7 — 研究转化及扩展

候选顺序：DBL-4 Stage 06+；DBR-01 正式公平对照；DBR-02；事务恢复；TCP/QUIC；更多 Go 实验；评估 Rust；商业化。每个候选重新评估能力、成本及证据。虚拟网络、多 Guest、持久介质与物理断电证据需要独立能力验证，不能由 tmpfs/预编译诊断推断。统一 Runner 闭环前冻结这些新增实施。

## 状态与交付纪律

每项任务分开记录 Designed、Implemented、Verified（范围与证据）、Merged、Released；不以合并或旧 CI 代替当前验收。dot 为唯一运行时代码写入者，核查与独立审查不启动平行运行时实现。不把 GitHub 评论或文档视为 dot 接收。单主题独立 PR、实际测试、正常 CI 和审查门禁、Rebase Merge、删除已合并分支（需要实际可用权限），禁止直接写 main、重写历史或绕过门禁。无部署授权，保持现有发布配置；使用 [CF-Pages-Skip] 标明不发布的变更并实际核对无部署，不跳过 GitHub CI。每次更新记录精确 commit、测试范围、证据、失败与未测项。
