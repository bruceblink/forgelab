# Database Systems Lab：DBL-0 审计与路线基线

版本：DBL-0/v1  
日期：2026-12-01  
状态：进行中；本文件是审计与设计基线，不表示 Stage 01–05 已在 ForgeLab 中运行。

## 目标与边界

ForgeLab Database Systems Lab（DBL）把 bruceblink/go-sqldb 作为数据库实现、教学代码和固定测试输入的唯一事实来源，把 bruceblink/forgelab 作为 Local-first、Unkernel-only 的实验执行与证据工作台。

本路线不是 Git 历史合并、整库复制、手工维护数据库分叉或第二套数据库实现。DBL-0 只建立来源、版本、契约、实验映射和验收缺口；不复制 go-sqldb 源码，不修改冻结标签，不改变既有 errgroup 实验，不部署或发布。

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
| Runner Contract | v1 | 当前请求为结构化对象，固定 registry；不把未注册实验当作可执行 |
| 当前 registry | go-errgroup-cancellation/v1 | DBL 实验尚未注册，DBL-1 前不得声称已有可执行 DB 实验 |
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

现有 Runner Contract v1 只支持固定实验 registry、单项活动运行、一个专用 Worker、结构化 queued/running/terminal 事件、固定 artifact 摘要、输出上限、deadline、AbortSignal 取消和 Worker 清理。它没有持久化队列、通用 Go module builder 或多包依赖图。

因此 DBL-1 必须先通过薄适配器和固定 registry 增加最小实验，而不是把 go-sqldb 全仓库暴露给浏览器。适配器必须：

- 只接收已绑定 experiment/revision，不接收宿主路径、任意命令、环境变量或动态依赖下载。
- 把 Stage 测试 fixture、Guest 输入和验收检查编入版本化 artifact manifest。
- 在 Guest 内使用临时文件完成 pager/WAL/CRUD reopen；不得把宿主文件系统当作数据库。
- 对错误退出、缺少或篡改 artifact、输出超限、deadline、取消和清理失败返回结构化失败。
- 将 source commit、source tree、stage tag、artifact SHA-256、toolchain 和 Unkernel release 写入结果元数据。
- 把浏览器结果定义为本地学习证据，不作为服务端认证或生产数据库耐久性证明。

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

- Stage 01–05 的 tag ref 均可解析到 DBL-0 表中的固定 commit SHA；这些 SHA 是当前远端观测值，实验仍需将 commit/tree 写入 artifact manifest，并在执行前重新校验 ref 未漂移。
- 五个冻结 tag 的 `go.mod` 均声明 Go 1.27 与 `toolchain go1.27.4`；五个冻结 tag 均没有 `go.sum`，当前未发现第三方 Go module 依赖。
- 五个冻结 tag 的 `LICENSE` 路径均返回 404。项目级 MIT 许可证后来通过 go-sqldb PR #24 合并到主线（`513ba4e`），但不会追溯修改冻结 tag；因此 DBL artifact 必须单独携带许可证 provenance，不能把当前 main 的 LICENSE 当作冻结 tag 内含文件。
- 上述内容读取是远端静态证据，不等价于 Go 1.27.4 的本地 `test`、`race`、`vet`，也不等价于 Unkernel Guest 验收。

## 当前未解决问题

- 已通过远端 tag 与 Git tree 解析核对 Stage 01–05 的不可变 commit/tree：Stage 01 `66c7992` / `4a3f7dc`，Stage 02 `916c2c6` / `7f08077`，Stage 03 `d3b75da` / `3bd4a93`，Stage 04 `5c3b670` / `8b055d6`，Stage 05 `7196d7f` / `aa947c4`。五个 tag 的 go.mod 均声明 Go 1.27 与 toolchain go1.27.4；均无 go.sum，当前未发现第三方 Go module 依赖。五个 tag 均不含 LICENSE，项目级 MIT 由 go-sqldb PR #24（合并提交 `513ba4e`）提供，第三方依赖闭包仍需逐项审计。
- 现有 ForgeLab v1 registry/前端是否足以承载临时文件与多测试 fixture，需要最小适配器设计和真实 Guest 试验确认。
- DBL 实验 artifact 的尺寸、编译时间和浏览器资源预算尚无测量值，不能预先放宽现有限制。
- 合法的源码分发方式、对应源码完整性和发布授权仍受 ForgeLab 既有门禁约束。

## 下一步

DBL-1 的首个实现切片已进入设计审查，详见 [docs/dbl-1-adapter-contract.md](dbl-1-adapter-contract.md)。该设计只覆盖 Stage 01 Memory KV 与 Stage 05 Table/Schema/Codec 的固定、只读/临时文件试验入口；尚未注册实验，尚未执行 Unkernel Guest。必须先完成 DBL-0 的 commit/tree、依赖闭包、许可证 provenance 和 artifact 证据门禁，再创建独立实验 PR。不复制源码、不注册浮动 main、不执行 Stage 06、不部署、不发布。
