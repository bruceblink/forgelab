# G2 原始证据私有留存与许可来源核查（2026-12-09）

状态：**PRIVATE RETENTION VERIFIED / LICENSE SOURCE PARTIAL / GUEST NOT_RUN**。基于 PR #43 上一轮 head `66a6d7660bb231aa6a737e89bc493d395077e138`。本轮不改变活动 Runner、环境锁、数据库 tag、依赖或发布门禁。

## 一、原始证据留存

在既有、访问受限的 ForgeLab 开发环境中，从原 G2 scratch 读取原始文件，复制到独立的持久化私有目录（目录权限 0700、文件权限 0600），逐文件核对长度与 SHA-256。未移动、清理、覆盖原始文件，也未上传原始日志到公开 GitHub 仓库。

- 历史摘要已绑定的 30 份 metadata/test/race/vet 原始记录，共 2,703,655 bytes，全部与未改写的历史摘要匹配。
- 额外 15 份补充记录，共 10,508 bytes：五阶段 module 列表、errgroup vendor 模式 module 诊断、starter tagged metadata 与负例输出/退出码、两组历史 WAL 生成/验证日志、tag 清单。这 15 份摘要于本次捕获，不冒充历史已经绑定的摘要。
- 实际复核五个 module 列表均只含 go-sqldb 主 module。starter 负例实际四项 FAIL、一项 PASS，package FAIL，exit 1，与历史摘要一致。两组历史日志均显示生成 15 行及兼容性验证 PASS。
- 全部 45 份，共 2,714,163 bytes；固定 [公开索引](g2-raw-evidence-20261209.json) SHA-256 `eceef06a1efc43ea0b0f1baddb280026a4295a5280e4026b12170ba83a277cef`。原始摘要 SHA-256 `fa9a9a58034e201be6d27a897efae78487b470b406b7fa234afb76fc0a18bb67`。
- 已实际创建并独立查询确认现有开发环境的恢复检查点 `v38`。未执行破坏性恢复，未验证异地备份或独立接收方下载；检查点与私有文件是开发证据留存，不是正式对应源码分发服务。

```sh
# 公开仓库中的固定索引检查，不检查私有原始字节：
python3 scripts/verify-g2-raw-evidence.py --index-only
python3 tests/g2-raw-evidence.test.py
# 在原授权开发环境中校验实际私有归档：
python3 scripts/verify-g2-raw-evidence.py --archive "$HOME/.local/share/forgelab/evidence/g2-source-20261209"
```

CI 仅验证索引与历史摘要，并执行独立负例；不伪称能读取私有原始文件。原始历史 JSON 保持 `raw_records_archived_in_repository=false`，不改写历史状态。两份合成 WAL 原始输入已经由上一轮独立归档。

## 二、固定依赖及许可证来源

### go-sqldb

实际远端五个 tag 均仍指向已登记 commit，本地固定 checkout 的 commit/tree 也一致。GitHub compare 证明 Stage 01–04 均为 Stage 05 的祖先（Stage 05 相对这四个快照分别领先 50、48、44、25 个提交，落后数均为 0）。本地浅 checkout 不具备全部祖先对象，因此未把本地 merge-base 失败解释为 tag 漂移。

五个冻结 tag 根目录无 LICENSE。项目所有者后续 [PR #24](https://github.com/bruceblink/go-sqldb/pull/24) 已合并，明确供 ForgeLab DBL-0 引用项目 MIT License；[许可提交](https://github.com/bruceblink/go-sqldb/commit/513ba4eabf2f3bbb0b99dc6cb06b5091a1da0afe) 的唯一父提交为固定 Stage 05，compare 确认仅增加 LICENSE 文件，Git blob `b18b11fb480d93b5a81f5c9c525ac231798ef213`。当前主线 LICENSE 同一 blob。许可记录必须独立绑定后续许可提交，不把许可文件伪装为历史 tag 的内容，不移动 tag。原始五阶段目标依赖元数据及 module 列表均未发现外部 Go module。

工程结论：已取得 DBL-0 引用该 MIT 许可的明确仓库证据；正式源码/制品分发仍应包含对应版权及许可文本，不据此宣称全部产品许可闭包完成。

### errgroup

实际 [golang/sync v0.7.0](https://github.com/golang/sync/tree/14be23e5b48bec28285f8a694875175ecacfddb3) tag 指向 commit `14be23e5b48bec28285f8a694875175ecacfddb3`。上游与 [固定 errgroup 原始文件清单](g2-errgroup-input-20261209.json) 中五个文件的 Git blob 精确一致：

- LICENSE：`6a66aea5eafe0ca6a688840c47219556c552488e`
- PATENTS：`733099041f84fa1e58611ab2e11af51c1f26d1d2`
- errgroup/errgroup.go：`948a3ee63d4ffe370a795e2233634309646d69b9`
- errgroup/go120.go：`f93c740b638ca5afc20c86e22b5fefc7b68f6670`
- errgroup/pre_go120.go：`88ce33434e2387b167457af3195f655e90968beb`

固定 vendor/modules.txt 声明 x/sync v0.7.0、显式 Go 1.18，Go 实际目标依赖记录只出现此一个外部 module；errgroup 与 go120 为活动源码，pre_go120 的合法排除已经由 G2 元数据证明。保留 BSD-3-Clause 版权、条件、免责声明和 PATENTS；未复制新的上游源码到公开仓库。

### Go 工具链与标准库

实际 [Go go1.27.4 源码 tag](https://github.com/golang/go/tree/7b2881024c95a11ddb86663a616340aa3a88b67f) 解析为 commit `7b2881024c95a11ddb86663a616340aa3a88b67f`。根 LICENSE blob `2a7cf70da6e498df9c11ab6a5eaa2ddd7af34da4`，PATENTS blob `733099041f84fa1e58611ab2e11af51c1f26d1d2`。实际开发主机 Go 1.27.4 linux/amd64 的 LICENSE SHA-256 `911f8f5782931320f5b8d1160a76365b83aea6447ee6c04fa6d5591467db9dad`、PATENTS SHA-256 `96f408bfae65bf137fc2525d3ecb030271c50c1e90799f87abf8846d8dd505cc` 已读取。六组原始目标 test-deps 数据分别记录 130 个标准库 ImportPath，并集亦为 130；未观察到 Standard 标记且位于 vendor 路径的记录。这不证明编译工具链或标准库制品的全部第三方 notices 闭包。

固定 ARM64 Go 分发 SHA-256 仍以 [环境锁](../../runner/platform-environment.lock.json) 为准；本次未重新取得并核对实际 ARM64 发行包全部 notice 和源码，不将 amd64 文件直接当成目标制品验收。

## 三、剩余阻塞及下一唯一任务

- ForgeLab 固定 head 根目录仍未发现 LICENSE/COPYING/NOTICE/PATENTS；自有实验与通用 fixture 的来源清晰，但项目级许可/分发授权尚无明确记录。不将公开仓库等同开放源码许可，不擅自选择或添加项目许可证。
- G2 需要对实际固定输入的许可来源、notice 保留方式及对应源码分发范围作出明确决议；Go 目标分发的实际源码/notice 闭包仍待核对。G3 生成实际 archive/recipe 时必须绑定其实际源码及许可证。
- [现行对应源码发布门禁](../source-release-gate.md) 仍是 BLOCKED；不能将开发期私有留存、许可证来源核查等同于真实收件人下载、独立备份、正式发布或授权。Unkernel 0.3.0 对应源码闭包及其他既有发布条件不变。

G2 保持 PARTIAL；不得提前启动 G3、修改活动 Runner、注册 SQLite、扩大公开分发或发布制品。
