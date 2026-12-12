# G5.4 第一增量：Stage 05 固定源码准入与私有制品

日期：2026-12-12。基线：765f8ebe4866814bc6cf8dcd519bacd7ee45b576。前置 [G5.3 正式退出回执](https://github.com/bruceblink/forgelab/pull/62#issuecomment-7652039984) 已通过。状态：LOCAL SOURCE ADMISSION PASS / G5.4 PARTIAL / REGISTRATION NOT RUN。

## 实施范围

go-sqldb 固定 tag stage-05-table，commit 7196d7fdfe513368f12ff87266100bc4945d2f73，tree aa947c406017d8fa637f31b5751331cdb3c1f998。实际远端 tag 与本地干净 checkout 一致。复用 G2 [固定清单](g2-inventory-20261209/stage05.json)、G3 [制品记录](g3-module-bundle-20261209.json) 及 Stage 01 已验收的源码准入和公共 Module Builder。仅允许 stage01、stage05 两个已审核快照；校验完整文件集合、commit/tree、Git blob、模式、长度及 SHA-256，拒绝额外文件和已审核排除项的变化。38 个跟踪文件中 23 个为 source、15 个为 excluded。历史 WAL helper stages/stage05/testdata/history_check.go 保留为 audited historical-fixture-tool 排除项，不加入运行制品。保留既有 Stage 01 API 及默认构建行为；可选 --stage05-checkout 必须配合 --stage01-checkout。四候选私有 corpus 原子交付。错误身份、输出路径越界或已有输出均拒绝。没有新增产品 Registry 项，不改变 Runner Contract、Guest 或离线格式。现有三实验的源码/制品身份保持原样。

## 实际本地验证

Go 1.27.4 linux/amd64、Node 24.22.3、Python 3.14.4（非冻结 3.14.11，正式 CI 复验仍必须执行）。新增测试 6/6 通过，耗时 82.782 秒。从固定输入真实重建完整四候选 corpus；Stage 05 完整验证结果与 G3 记录一致（宿主参考记录除外）。其他三个候选的 Manifest、Artifact 与 Base Module 身份保持不变。

- Manifest SHA-256: b5e13e8b94a521ee41ca015d4cdcd7aa4ee342e6bd63b0727489712b9527ff90
- Artifact SHA-256: 16c15913e97b7a924e9b1ced01d81872f43f3619ce3989b7204d07775d753c7f
- Base Module SHA-256: 0ac2137b1d85fde8e457b1c160233a9c5821124f8d30c28e7f0803fd29841ab4
- 7 packages / 21 compile units / 7 test targets / 47 checks / 191 artifact files / 92,366,166 expanded bytes / 24,187,883 compressed bytes / 3 chunks.

以上是构建与验证描述，不是 Guest 测试执行结果。详细实际记录及原始测试日志 SHA-256 见 [机器记录](g5-stage05-admission-20261212.json)。

## 复跑

使用冻结构建工具链、既有校验过的 Go ARM64 发行包与 x/sync ZIP，以及两个固定且干净的 checkout。输出目录必须位于源仓库之外。

```sh
export FORGELAB_G5_STAGE01_CHECKOUT=/absolute/path/to/frozen-stage01-checkout
export FORGELAB_G5_STAGE05_CHECKOUT=/absolute/path/to/frozen-stage05-checkout
export FORGELAB_G3_TARGET_GO=/absolute/path/to/go1.27.4.linux-arm64.tar.gz
export FORGELAB_G3_X_SYNC_ZIP=/absolute/path/to/x-sync-v0.7.0.zip
python3 -B tests/g5-stage05-admission.test.py
```

CI 新增固定 Stage 05 commit 获取与上述测试，保留原有 Stage 01 及全部浏览器门禁。未修改产品 catalog 或注册选择、未部署或授权发布。待 PR 审查、完整冻结 CI、Rebase 及准确主线复验；随后真实 Guest 验证包括所有 47 个检查、包级测试目标、存储与恢复语义、取消及资源边界，再推进正式产品注册。本增量不宣称 Stage 05 Guest 或 G5.4 已通过。
