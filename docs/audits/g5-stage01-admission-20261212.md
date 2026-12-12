# G5.3 第一增量：Stage 01 固定源码准入与私有制品

日期：2026-12-12。基线：84bbd7ba33820ee8a89ebb74781abaea32482338。
状态：LOCAL SOURCE ADMISSION PASS / G5.3 PARTIAL / REGISTRATION NOT RUN。

## 准入及确定性身份

依据 G2 [固定清单](g2-inventory-20261209/stage01.json) 和 G3 [实际制品记录](g3-module-bundle-20261209.json)。使用已经存在的、干净的 go-sqldb checkout，不修改上游。上游 stage-01-memory-kv，commit 66c799227429ca9b52a291413614dd8b79a61bf1，tree 4a3f7dcdb7507084a399ca3450fa8b16367d4a0c。准入复用 G2 源码审计器，全部九个文件的 Git blob、模式、长度和 SHA-256 均须一致；三个构建输入为 go.mod、store.go、store_test.go，六个文档/CI 文件保留为已审计排除项。不允许额外文件、工作树修改、源码内输出或覆盖现有输出。

唯一 Module Builder 构建固定输入，完整结果须等于 G3 Stage 01 记录（宿主执行参考记录除外），否则不得提升临时制品到指定输出。可选私有三候选 corpus 仍原子交付，产品默认选择不变。

- Manifest SHA-256: 55065b06b342ede14266aba000af75f06f9a4f78bf0fb018280d5562603c4a48
- Artifact SHA-256: 889cc6d8feac0b53266dacee6c7f6e036ce3cd1b1e7310e660bfab3e9a890f1e
- Base Module SHA-256: a9197e6f3c71b58915d23e36761309da0cfa3eec1072702937fc3120cb93cfce
- 141 files / 92,134,152 expanded bytes / 24,151,489 compressed bytes / 3 chunks / 3 compile units / 1 target / 2 checks.

## 独立许可证来源与产品 notice

G2 固定 Stage 01 源码树没有 LICENSE 文件。不能把后续许可文件伪装成冻结源码的一部分。项目后续 MIT 许可来自 go-sqldb commit 513ba4eabf2f3bbb0b99dc6cb06b5091a1da0afe，其父提交为 Stage 05 commit 7196d7fdfe513368f12ff87266100bc4945d2f73。实际 LICENSE Git blob 为 b18b11fb480d93b5a81f5c9c525ac231798ef213，1067 bytes，SHA-256 50439e24a761ce1d304c627bb9f17a1658b07f0f156ba3f8aeca67811fc933c7。原文独立保存在 g5-stage01-go-sqldb-license.txt，机器记录绑定来源。产品构建将它作为 runner-notices/SQLDB-LICENSE 单独分发，不修改 Stage 01 Manifest 或 Artifact。该 notice 不等同于完整对应源码交付，也不解除 docs/source-release-gate.md 的历史发布边界。

## 实际验证

Go 1.27.4 linux/amd64、Node 24.22.3、Python 3.14.4（本地实际版本，非冻结 3.14.11）。固定 ARM64 Go 发行包与 x/sync ZIP 复用现有摘要校验。实际独立 Stage 01 构建一次，完整三候选构建一次，Stage 01 身份均与 G3 记录一致；原 errgroup-v2、real-module 的三个身份摘要仍与 G4 审计记录一致。新增 5/5 测试通过，耗时 65.217 秒，原始本地测试日志 SHA-256 为 0755187c671ecd84eebb447c1f386f08945fea4b84910a9ac7681cd5b27c146f。未声明本地冻结工具链验收通过。

复跑（使用冻结构建工具链以及已经核对的固定发行包）：

```sh
export FORGELAB_G5_STAGE01_CHECKOUT=/absolute/path/to/frozen-stage01-checkout
export FORGELAB_G3_TARGET_GO=/absolute/path/to/go1.27.4.linux-arm64.tar.gz
export FORGELAB_G3_X_SYNC_ZIP=/absolute/path/to/x-sync-v0.7.0.zip
python3 -B tests/g5-stage01-admission.test.py
```

CI 增加获取固定 commit 的干净 checkout、私有语料重建及全部五项新增回归；不修改现有冻结工具链、原有测试、发布规则或 Runner 契约。

## 未验收边界

本增量仅处理私有源码和制品准入。G5.2 [正式退出](https://github.com/bruceblink/forgelab/pull/60#issuecomment-7645198795) 已核对。此增量不改变正式产品 Registry、UI、Worker 或离线发行，不授权任何新的产品运行，不宣称 Guest、Stage 01 正式产品、Stage 05、G6、发布或生产部署已经验收。仍须完成 PR 审查、完整 CI、Rebase 及精确主线复验；后续注册与真实产品 Guest 验收独立推进。
