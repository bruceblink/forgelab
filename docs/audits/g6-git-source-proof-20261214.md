# G6 独立 Git 对象来源证明候选（2026-12-14）

状态：LOCAL SCOPED VERIFIED / REMOTE CI PENDING / G6 PARTIAL。

基线：PR #74 正式验收主线 `d33e7fcd6b1c17a3a4e94307ce78d6d3165fe1d4`，Tree `f58f274fef211e17b33e3aa1eed9194d2f0043ce`。[最终回执](https://github.com/bruceblink/forgelab/pull/74#issuecomment-7687477591)。

## 范围与不变量

- 可信构建入口读取原始 Git commit、tree、blob；重算 Git SHA-1 对象标识（含对象类型、长度和原始数据），使用完整子树遍历、固定路径、普通 blob 和大小/数量预算；以 inventory SHA-256 独立约束内容。禁止替换引用及惰性对象获取；不由 HEAD、分支或 Tag 解释历史 commit。
- 完整本地库缺少固定 commit 时拒绝；浅克隆明确缺少该对象时，向唯一固定 HTTPS 仓库获取准确 commit 到临时 bare Git 对象库。验证后销毁临时库，不改变 checkout、HEAD、shallow 文件或对象集合。对象存在但类型、内容、树不匹配时拒绝。Git 对象库及可信构建器本身仍属于可信构建输入。
- 普通 repo-module 的实际材料化需同时通过历史对象与现行完整工作区清单验证；历史 errgroup 原始树及派生输入逐项绑定；外部数据库根树原始对象证明叠加现有准确 clean checkout 准入。
- 不修改已审核 inventory、候选 Manifest/制品身份、产品声明、Runner Contract、实际 Runner、Go/Unkernel 冻结锁、资源预算或发布流程。使用既有 Contract Reference 作业追加专项测试，无新 CI 作业。
- 不将 Git 对象内容身份当作作者签名、远端所有权、法律合规、实际新增模块或 CORE_FROZEN 的验收。

## 本地实际证据

- Git 2.53.0；Node v24.22.1；默认 Python 3.13.17；Go 1.27.4 linux/amd64。不是完整冻结环境验收。
- `python3 -B tests/g6-git-source-proof.test.py` 9/9：真实对象、完整根树、错误 commit/tree/path、错误字节与文件集合、替换引用与 HEAD 变化、非普通文件、真实临时 Git 库浅克隆获取及通用材料化拒绝伪造。
- 固定 errgroup commit `4ebf1c065a986751ecbefa97037c34cd150b8613`，模块子树 `886bd56efeea7d53f99bf9c8bee5980957aa2ee4` 16/16；原始 blob 与历史适配器实际读取一致，派生 base_files 12/12 与历史清单相同。
- 固定 real-module commit `8e884177deadbfc4fc0ff318f198b6e8a5bfe105`，模块子树 `b39a74888dce5f57cde6f3b78b9044990b609889` 9/9，真实 prepare_repo_module 9/9。
- 实际 Stage 01 固定 checkout 9/9、Stage 05 固定 checkout 38/38，分别通过 admit_database_source 的新增原始 Git 对象及既有工作区证明。
- 实际 GitHub HTTPS depth=1 no-checkout 克隆当前准确 main，两个历史 commit 起初均不存在；私有库获取、验证和清理 2/2，通过后调用方仍无历史 commit，HEAD 不变。合成浅克隆测试另验证 shallow 原始字节和工作区状态不变。
- 固定 Go 1.27.4 Linux ARM64 归档 67129258 bytes，SHA-256 `3392582988a273a87ab5043ee1b2c9c17a2c3c00580bf9326c47a2e0aaaeac92`；x/sync v0.7.0 归档原摘要均通过。实际 Stage 01/05 非全量重建回归分别 5/5、12/12（各自保留唯一全量制品重建用例交远端门禁；不算作已通过）。
- 本地仅完成专项与实际来源准入；未将其作为全量候选构建、真实 Guest、完整静态/离线或远端 CI 验收。

## 退出条件

保持 WIP=1、Draft、Unkernel-only、Go 1.27.4。准确 PR 及 Rebase 后准确 main 两套 CI 各四项全部成功，原始 checkout 与候选/合并 Tree 核对，专项 9/9，四个正式候选从固定来源重建，历史 Manifest/artifact/base module 12/12、五份 notices 原摘要不变，完整索引、真实 Guest、浏览器、工作区、离线、Pages preview 及对应归档均通过；独立审查无实质阻塞后才允许 Rebase Merge。静态/离线身份如有变化必须重验。仍待实际新增 module 端到端、跨版本隔离及冻结门禁，不创建正式发布或部署。
