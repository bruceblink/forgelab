# Database Systems Lab：DBL-0 审计与路线基线

版本：DBL-0/v1  
日期：2026-12-01  
状态：进行中；本文件是 DBL 业务审计与验收基线，不另立执行契约，不表示 Stage 01–05 已在 ForgeLab 中运行。2026-12-03 统一设计以 [Runner Contract](../runner/contract/contract.md) 为唯一权威。

## 目标与边界

ForgeLab Database Systems Lab（DBL）把 bruceblink/go-sqldb 作为数据库实现、教学代码和固定测试输入的唯一事实来源，把 bruceblink/forgelab 作为 Local-first、Unkernel-only 的实验执行与证据工作台。

本路线不是 Git 历史合并、整库复制、手工维护数据库分叉或第二套数据库实现。DBL-0 只建立来源、版本、契约、实验映射和验收缺口；不复制 go-sqldb 源码，不修改冻结标签，保留既有 errgroup 教学行为（统一重构执行实现），不部署或发布。

## 已核对基线

| 项目 | 固定值 | 证据与用途 |
| --- | --- | --- |
| go-sqldb Stage 01–05 | commit/tree 已静态固定；运行与依赖闭包仍待核验 | 本次 DBL-0 静态核对；DBL-1 仍需绑定 artifact manifest 与真实 Guest 证据 |
| Stage 01 标签 | `66c799227429ca9b52a291413614dd8b79a61bf1`；tree `4a3f7dcdb7507084a399ca3450fa8b16367d4a0c` | 远端 tag/commit/tree 静态核对；用于固定 Memory KV 参考 |
| Stage 02 标签 | `916c2c6393ebfa68826712e44847af9d3887659e`；tree `7f080771460751418c2f09401454e256fd262052` | 远端 tag/commit/tree 静态核对；用于固定 B+Tree 参考 |
| Stage 03 标签 | `d3b75daf9648170f815da8c3bba6f17dae9a4a48`；tree `3bd4a93db8e5b18b37ffee7127c484fbb183527e` | 远端 tag/commit/tree 静态核对；用于固定 Pager 参考 |
| Stage 04 标签 | `5c3b67058f67b64d960b9ad9b29930e401f8212c`；tree `8b055d6f268c846598a5287dcd40194897389b18` | 远端 tag/commit/tree 静态核对；用于固定 WAL/Durable KV 参考 |
| Stage 05 标签 | `7196d7fdfe513368f12ff87266100bc4945d2f73`；tree `aa947c406017d8fa637f31b5751331cdb3c1f998` | PR #23 合并后的重建 tag/commit/tree；用于当前冻结参考 |
| 历史快照 | 40e0c601a7cd4347088d7b16cdf5b6d0573adf20 | 只作历史证据，不作为新实验输入 |
| ForgeLab main | 0dc738167604fbcf8cf0b0d01bbdb37b1e983fdc | 本审计的 ForgeLab 代码基线 |
| 用户执行引擎 | Unkernel v0.3.0-261129-61519ce；kernel SHA-256 `041e9575851adc93bd7f3b99a7e5fb00cc94db88326bff521371262de22270e9`；归档 SHA-256 `bc59260593b515412e072c9184256b758416d46c17f18609c5090019e2349f5c` | 只允许浏览器内 Guest 执行；不使用 Go API、Node Runner、容器执行池或远程数据库；固定值来自 ForgeLab 构建脚本 |
| Go 工具链 | Go 1.27.4 | 原生 test/race/vet 只是开发基线；用户实验必须在 Unkernel ARM64 Guest 中运行 |
| 前端工具链 | pnpm 12.24.0 | 沿用 ForgeLab 已批准构建基线 |
| Runner Contract | 统一 v2 设计；原 v1 为历史实现 | 统一请求、Manifest、生命周期、结果与错误；新实现未验收 |
| 历史代码 registry | go-errgroup-cancellation/v1 | 待迁移至统一 registry；DBL 尚未注册，不能声称可执行 |
| 许可证文件 | go-sqldb 项目级 MIT 已在 PR #24（合并提交 `513ba4e`）生效；第三方依赖仍需单独核对 | 项目级许可证可引用，但依赖闭包仍需逐项审计；不复制或公开分发第三方源码 |

## Stage 到实验的显式映射

下表是待实施映射，不是当前已存在的 registry。每个条目必须在 DBL-1/DBL-2 中绑定 go-sqldb 源码提交、测试输入、ForgeLab revision、artifact manifest 和 SHA-256 后，才可标记为 validated。

| go-sqldb 阶段 | 建议实验 ID | 初始 revision | 主要证据 | 状态 |
| --- | --- | --- | --- | --- |
| Stage 01 Memory KV | go-sqldb-stage-01-memory-kv | v1 | ordered KV、copy 语义、重复/不存在键负向断言 | 未注册 |
| Stage 02 B+Tree | go-sqldb-stage-02-btree | v1 | split/order/model invariants、边界插入与查找 | 未注册 |
| Stage 03 Pager/Cache | go-sqldb-stage-03-pager | v1 | flush/sync、缓存边界、Guest-local 临时文件 reopen | 未注册 |
| Stage 04 WAL | go-sqldb-stage-04-wal | v1 | sequence、commit、CRC、tail recovery、I/O fail-stop | 未注册 |
| Stage 05 Table/Schema/Codec | go-sqldb-stage-05-table | v1 | ordered row/v2 keys、三代格式、Int64 alias、CRUD/restart | 未注册 |

Stage 06 Secondary Index/Range 只有在 Stage 05 的 ForgeLab acceptance 完成后，才进入 DBL-4 的下一轮规划。Stage 07–12 不提前复制或注册。

## 当前 ForgeLab 契约与 DBL 差距

DBL-1 是平台统一完整 Go Module Builder 的首批真实验证场景，而不是独立 execution profile。所有实验共用 [统一 Runner Contract](../runner/contract/contract.md) 定义的 Manifest、编译图、请求、生命周期、摘要和错误语义。固定 DBL 实验不允许编辑；不得暴露宿主目录、任意命令、动态依赖或远程执行。Tag 只在发布构建/注册门禁联网核验，离线 Guest 使用已经固定的 commit/tree 与文件摘要。

### DBL-1 业务验收

- Stage 01 的冻结 module 仅有一个活动 package，须完整编译原始源码与测试；保留 copy、排序/范围、覆盖/删除/不存在语义。不能为满足多包数量要求修改冻结源码，也不能将重复 Set 错误地定义为必须失败。
- Stage 05 包含 KV、B+Tree、Pager、WAL、Durable KV、Codec、Table 等活动 package；须保留完整依赖和原始测试边界。覆盖 schema/codec、CRUD、Guest-local reopen、历史三代行键、Int64 alias identity、重复主键/冲突/损坏与跨 handle 并发。
- 固定历史行键见 [Stage 05 vectors](../runner/contract/vectors/stage05-row-key-vectors.json)，PR #19/#20 历史 WAL 必须另行生成并固定摘要、命令和来源；不能用被测编码器生成历史预期。
- 独立多包、多文件及内外测试变体的真实 Go fixture 验证通用编译能力；Stage 05 使用真实完整图验证。Stage 02–04 的依赖编译及测试不等同于单独注册或推进 DBL-2。
- 两个 Stage 均须真实 Guest 正向/负向、编译/链接/测试失败、篡改/依赖图、输出上限、取消、deadline、清理、独立重跑及离线验收；具体协议矩阵引用统一契约，不重复定义。Guest-local reopen 与 fresh Guest 历史 fixture 恢复不等同于宿主物理崩溃耐久性证明。

## DBL-0 证据门禁

在 DBL-1 开始前，必须补齐并在对应 PR 中记录：

1. go-sqldb 每个 Stage 的固定源码提交/tree、测试命令、测试 ID、Go 1.27.4 结果和 race/vet 结果。
2. Stage 05 重建标签与历史 fixtures 的来源关系；PR #19/#20 的 WAL/row-key 固定 hex vectors 必须作为外部测试输入。
3. ForgeLab artifact manifest 结构、source/license provenance、适配器版本和每个文件的 SHA-256。
4. go-sqldb 与 ForgeLab 的许可证和源码分发义务；不猜测许可证，不在证据缺失时复制或公开分发。
5. 现有源码分发、离线和 F2/F3 工作流的冲突清单；DBL 不得替换、放宽或重复这些门禁。
6. DBL-1 的真实浏览器验收矩阵和资源/时间测量方案，区分 Guest-local reopen、fresh Guest fixture recovery 和宿主物理崩溃耐久性。

## 已完成的 Stage 01–05 远端证据核对

截至 2026-12-01，已对五个冻结 tag 逐项执行 GitHub 内容读取：

- Stage 01–05 的 tag ref 均可解析到 DBL-0 表中的固定 commit SHA；这些 SHA 是当前远端观测值，实验仍需将 commit/tree 写入 artifact manifest，并在发布构建/注册前重新校验 ref 未漂移，用户离线执行不访问远端。
- 五个冻结 tag 的 `go.mod` 均声明 Go 1.27 与 `toolchain go1.27.4`；五个冻结 tag 均没有 `go.sum`，当前未发现第三方 Go module 依赖。
- 五个冻结 tag 的 `LICENSE` 路径均返回 404。项目级 MIT 许可证后来通过 go-sqldb PR #24 合并到主线（`513ba4e`），但不会追溯修改冻结 tag；因此 DBL artifact 必须单独携带许可证 provenance，不能把当前 main 的 LICENSE 当作冻结 tag 内含文件。
- 上述内容读取是远端静态证据，不等价于 Go 1.27.4 的本地 `test`、`race`、`vet`，也不等价于 Unkernel Guest 验收。

## 当前未解决问题

- 已通过远端 tag 与 Git tree 解析核对 Stage 01–05 的不可变 commit/tree：Stage 01 `66c7992` / `4a3f7dc`，Stage 02 `916c2c6` / `7f08077`，Stage 03 `d3b75da` / `3bd4a93`，Stage 04 `5c3b670` / `8b055d6`，Stage 05 `7196d7f` / `aa947c4`。五个 tag 的 go.mod 均声明 Go 1.27 与 toolchain go1.27.4；均无 go.sum，当前未发现第三方 Go module 依赖。五个 tag 均不含 LICENSE，项目级 MIT 由 go-sqldb PR #24（合并提交 `513ba4e`）提供，第三方依赖闭包仍需逐项审计。
- 统一 registry/前端、完整 Module DAG、临时文件与多测试目标须按 P2 重构并进行真实 Guest 试验。旧兼容式 PR #25 不构成实现证据。
- DBL 实验 artifact 的尺寸、编译时间和浏览器资源预算尚无测量值，不能预先放宽现有限制。
- 合法的源码分发方式、对应源码完整性和发布授权仍受 ForgeLab 既有门禁约束。

## 下一步

开发顺序统一引用 [线性开发计划](../DEVELOPMENT_PLAN.md)。当前先关闭 G0/G1，再完成 G2（DBL-0 与 errgroup provenance），随后 G3/G4，最后 G5/G6 的 Stage 01/05 真实 Guest 试点与原子替换。原兼容式 PR #25 实际已合并，不构成新版实现或验收。DBL-2/3/4 后置。冻结源码、来源及业务验收条件保持不变；不另建 DBL Runner，不启动独立 go-sqldb 实施路线。

## 2026-12-09 G2 来源证据增量

G1 数据契约已通过最终验收；G2/DBL-0 仍为 PARTIAL。[来源审计](audits/g2-source-admission-20261209.md) 记录五个冻结 Stage 的实际 Go 1.27.4 ARM64 元数据和原生 test/race/vet。PR #19/#20 的历史 WAL 已各自生成两次、验证一致，并在冻结 Stage 05 对副本执行兼容性复验。原始日志与原始 WAL 字节仍保留于隔离开发环境；[复跑脚本](../scripts/verify-dbl-history-fixtures.sh) 使用三个精确源码快照，校验固定 helper、WAL 大小与摘要，不使用当前编码器生成历史预期。许可/对应源码、完整文件清单、errgroup 迁移、独立真实多包样例和后续 Guest 验收仍未闭环。不得据此标记 DBL-0 或 DBL-1 validated，不移动标签，不新增数据库实现。

G2 已补充 [Stage 01–05 逐文件来源证据](audits/g2-inventory-20261209/README.md)，完整记录每个固定快照的 Git blob、原始 SHA-256、Go 活动文件及测试变体。保留原始测试中的子进程重启语义，G5 不得静默跳过。此补充不关闭 DBL-0 的许可及历史 WAL 原始证据持久化门禁。
