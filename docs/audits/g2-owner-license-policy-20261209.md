# G2 许可来源与技术验收决议（2026-12-09）

## 一、项目负责人声明

项目负责人在 ForgeLab 开发会话明确指示：“开源协议不作为发布门禁，以后存在法律问题，我一律承担”，随后明确 ForgeLab 自有源码的开源协议为 GPLv3 和 AGPLv3。

据此记录 ForgeLab 自有源码的许可证体系为 **GNU GPL v3 / GNU AGPL v3**。本次只记录已明确的两个许可证名称。负责人尚未指定按文件或模块适用的范围、是否为二选一双许可、或是否包含 later 版本；不擅自生成 OR/AND SPDX 表达式，不添加可能错误覆盖全库的 LICENSE 文本。第三方组件保留其自身许可证及声明。此记录不重新许可第三方代码。

## 二、现行内部验收政策

从本决议起，开源许可证选择、许可法律审查与对应源码分发法律合规结论作为风险记录，不再作为 ForgeLab 内部技术验收、实验准入或发布流程的独立阻塞门禁。项目负责人承担其明确接受的风险；这不构成法律合规认定或第三方权利义务的免除。已取得的许可文本、源码、notice 和未解决事项继续完整保留。

固定源码与依赖的身份和完整性、可信构建、实际 Guest、制品与结果校验、资源预算、访问权限、鉴权、CI、代码审查、Rebase 合并及实际发布授权保持不变。不得以许可政策调整降低技术门禁、篡改历史证据或自动发布。历史对应源码候选和旧版预检工具继续作为原始风险与完整性诊断记录；其历史 BLOCKED 不等于本决议后所有新版本的技术验收失败，不得将旧候选升级为已核验合规制品。

## 三、G2 实际技术证据

本决议绑定 [PR #43](https://github.com/bruceblink/forgelab/pull/43) 前一证据 head `c5ac26992c77129042bf73177f962afec13ad1ea`；其 [CI](https://github.com/bruceblink/forgelab/actions/runs/48255092940) 和 [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/48255092945) 均已通过。新 head 仍须通过完整 CI 与普通代码审查。

- [固定数据库源码](g2-inventory-20261209/README.md)：五阶段 tag、commit/tree、103 条跟踪文件、54 条编译变体已核验。
- [原生参考](g2-source-admission-20261209.md)、[历史 WAL](g2-history-wal-20261209/README.md)：固定 Go 原生 test/race/vet、两份历史输入及兼容性复验通过。
- [errgroup](g2-errgroup-input-20261209.md)、[独立多包样例](g2-real-module-20261209.md)：纯库输入迁移、正负例、实际编译元数据及 ARM64 交叉编译证据已取得。
- [原始日志与许可来源](g2-retention-license-20261209.md)：45 份原始记录已私有持久化，历史摘要保留；go-sqldb 的后续 MIT 许可及 x/sync v0.7.0 上游文件已核对。
- [目标工具链](g2-go-arm64-20261209.md)：冻结 ARM64 Go 发行包与官方源码包全部 15,638 个共有文件一致（含 12,026 个 src 文件）；6 个生成源码及 38 个 notice 文件单独登记，未声称重建官方工具链。

本轮进一步核查冻结 Unkernel 源码 tag `v0.3.0-261129-61519ce` 的 commit `61519ce4e5ce3a34fe06d72844a40dbe188673da`。实际源码归档 SHA-256 `02c041076068e39cdfe15fae22f561b61b87d9a371badfaba62a4bfe27aa98ca`；归档内 LICENSE、LICENSE-MIT、README.md、THIRD-PARTY.md 的四个 Git blob 与远端一致。固定上游 README 声明项目默认 GPL-2.0-or-later、JavaScript SDK 和页面为 MIT；实际发行包 package.json 声明 MIT AND GPL-2.0-only。发行包中的三个许可证/声明文件与对应源码归档逐字节一致。冻结本地参考 runtime 的 21 个 vendor 文件（18,676,583 bytes）与 [原始 provenance](source-provenance-unkernel-v0.3.0-261129-61519ce-20261201.json) 完全匹配；kernel SHA-256 与环境锁一致。此项核对不是对当前生产部署的核验。

实际复跑现有 `scripts/check-offline-release.py`（脚本和输入 Git blob 与该 head 一致），验证历史 0.3.0 候选 35 个实际分片、857,006,080 bytes、归档 SHA-256 `d33cd1d31015112948e4f35bd498d674b31906b88c37a71c9397f4d941ff502b`。原预检真实返回 exit 2、BLOCKED、physical_candidate_verified_this_run=true、publication_authorized=false。七个历史未闭合项为对应源码审查、许可声明审查、接收方下载、留存恢复、Pages preview、Keystone entitlement、负责人发布授权；保留原始结论，不改写为 PASS。具体实际发布前仍须核对当前版本、发布授权和适用的技术条件。

## 四、阶段验收结论

**G2 技术证据齐备，负责人许可政策阻塞已解除；G2 最终验收待本增量 CI、代码审查与 Rebase 合并。** 不声称法律合规闭包通过，不声称 G3 已实施。G2 验收合并后，按既定线性开发计划推进 G3 通用 Module Builder。G3 仍须对实际生成的 archive、源码和 recipe 绑定固定来源及字节；G4/G5 仍须证明真实 Unkernel Guest 执行，SQLite 不提前注册。

后续最终审查增量：历史 WAL 复跑改用共享固定 Git 树逐文件校验，实际隐藏修改负例拒绝，固定输入正例与 17 项回归通过；参见 [G2 来源审计](g2-source-admission-20261209.md)。新 head 仍须完整 CI 与普通审查通过。
