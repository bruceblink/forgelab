# G5.2 多实验制品暂存及验证增量（2026-12-12）

状态：LOCAL ASSET SET PASS / PR AND MAIN CI PENDING。G5.1 已正式通过，[PR #55 最终验收](https://github.com/bruceblink/forgelab/pull/55#issuecomment-7626513249)。实际基线 main `e0f4cadf74ff4834be75b3c76649eae5f23dccc8` / Git Tree `f47cbe0028d68ddb99ccebb5aca939605b2ae28c`。本轮仅实施多包样例产品接入的第一项基础增量，不提前宣告 G5.2 整体验收。

## 问题与实施边界

在准确基线上使用既有两个真实制品复现：原暂存只输出 errgroup；给隔离静态目录加入第二个完整制品后，静态及离线清单验证均因 mixed runner candidate identities 拒绝。Service Worker 仍以一个 runner 对象、一个命名空间及 errgroup 编辑路径作为发行身份。两个现有制品合计 71,461,133 字节（68.15 MiB），不含后续 UI/清单变动，低于现有 256 MiB 总预算。

- `stageReviewedAssetSet` 只接收构建期经审核的候选 ID，按确定顺序复用同一个 prepare、verifyBinding、verifyArtifact；分别核验已提交的 Manifest、artifact、base module 摘要、来源及编辑集合。只有所有候选验证通过才整体移动暂存目录。未审核、重复或路径型选择拒绝。
- `verifyRunnerAssetSet` 以显式传入的可信构建期 catalog 为唯一集合依据，核查实验/revision 及 Manifest 摘要唯一性、目录集合精确相等、每个制品完整字节及编辑资产。固定样例 editor=null，不允许编辑文件。磁盘目录不得扩充 authority。
- 现有生产 CLI、verifyRunnerAssets 包装及实际编译 catalog 保持单条目；新共享函数仅在构建期及真实私有 corpus 测试使用，不新增用户可选择的注册机制、第二 Runner、旧协议或替代执行后端。原 offline manifest 和 Service Worker 尚未迁移，不得向产品分发两个身份。
- 完整 corpus 构建（现有 CI browser (0)）必须运行新增回归；不新增 corpus 构建，不改变工作流、资源预算或环境锁。现有 errgroup 及负向浏览器门禁仍完整执行。

## 实际本地结果

Node 24.22.3 / pnpm 12.24.0。使用保留的真实 common Module Builder corpus（不是合成 archive 或 Guest 模拟结果）。新测试 7/7，零跳过；涵盖双条目审核制品和确定顺序、原产品生成 catalog 字节相等、单产品拒绝双目录、重复逻辑身份/摘要及非法选择、缺失/额外命名空间、固定样例编辑绑定/文件拒绝、同尺寸跨身份替换 chunk、第二制品失败不产生部分暂存。真实多包输入两个 package、7 个编译单元、2 个目标、5 个 checks，未在本增量新运行 Guest。

| 固定候选 | Manifest SHA-256 | Artifact SHA-256 | Base module SHA-256 |
|---|---|---|---|
| errgroup/v2 | 08b148cf77e2ef5e8b3d9b70446be371946f27d2948e1bb617dad860f0af77fd | a26e316450815efbb66e01ebb5080d242a971b42783fa0362e3804942cf45e55 | 0df5ea4217806d10584abcb97ec2b38a8c47977a3f76b998fcdcd8ff3bd8e64b |
| g3-real-module-reference/candidate-20261209 | a09c101044a01dc58acee341dc9960154cfe8163d733eda3f2904dc52e03beee | 64be0ae586e32b9a0bd65d95e69240898dcad91c718a2b3b848cecb1f3e26db2 | 975dcfb15c5dfd531e161dfae3a9db597b0a964b7731202216f135e251524a97 |

Web staged 46/46；G1 341/341；离线清单与浏览器许可证 6/6；Pages preview hook 1/1；bash -n、TypeScript/Vite、单产品静态复验通过。原产品重新构建 40 文件、47,237,971 字节，inventory SHA-256 与基线完全一致。正式 CI 仍须复跑完整构建、全部真实 Guest、浏览器及 HTTP 离线矩阵；未在本增量本地重跑全部浏览器/Guest 或完整 HTTP 离线矩阵。本地 Python 3.14.x 补丁差异遵守负责人既有决议，正式 CI 保持冻结配置。

## 复跑命令

使用已由共同 Builder 生成的完整真实 corpus 和现有已安装产品资产：

```sh
FORGELAB_G4_CORPUS=/absolute/path/to/reviewed-corpus node --test scripts/tests/g5-multi-assets.test.mjs
FORGELAB_G4_PRODUCT_PUBLIC="$PWD/web/public" node --test web/tests/g4-supervisor.test.mjs web/tests/g4-asset-catalog.test.mjs
node --test runner/contract/tests/*.test.mjs
(cd web && pnpm run build)
node scripts/verify-static-site.mjs web/dist
FORGELAB_REFERENCE_DIST="$PWD/web/dist" node --test scripts/tests/offline-manifest.test.mjs scripts/tests/browser-notices.test.mjs
FORGELAB_REFERENCE_DIST="$PWD/web/dist" node --test scripts/tests/pages-preview.test.mjs
```

## 原始证据

私有 Sprite `g5-multipackage-preflight/` 中的原始文件 SHA-256：

- single-catalog-boundary-evidence.json：`7336b874c860d0f239dd5ce90669b9290fd59bb33403b11d8604dc29335a04e1`
- g5-multi-assets-local.log：`6dc23dc4dd03867cb3dbcdd609848ab739b9b3bc488978aaca7fb1177c4f4295`
- g5-multi-assets-web.log：`a36bf5dfcd6cb1252a8cdce4c3093fe793c62e4b2662f539bba4292f185aca43`
- g5-multi-assets-g1.log：`6afaf92e0e8f1bc8f1cdcb46b584281068a39c3bebc62f2ff3ae4acb41f0b24b`
- g5-multi-assets-build.log：`5a8eefe97516f97382c827e6389a476281b9a35fa64ee574d6d03b3917b7131d`
- g5-multi-assets-inventory.json：`ae57675efc557fb49f15d01560f7963ce9300c645909d8ef75470da14e15f257`
- g5-multi-assets-offline.log：`0798629533f96e258ed445de6b39f75a7250eb8e33e16e14a7296bf42b736eaf`
- g5-multi-assets-pages.log：`835faecfe19d9a8b10beeb0cef04c37b65c9cd70e3c68e7fb0b6c422d686eaed`

实际受测文件 SHA-256：

- scripts/build-browser-assets.sh：`971fa206214526762df176661e4e159676e04ab4988858fd8bcb029d77b7cec7`
- scripts/stage-runner-assets.mjs：`b51ed349c4a6c524484fc1c882a45af5792d91dc30b7327bf224fe5a5576f673`
- scripts/verify-runner-assets.mjs：`af3aff05dc505166aa7e8d5d2c2ec71405146d08dcba648735e699e8a03e7940`
- scripts/tests/g5-multi-assets.test.mjs：`775f6e0ee6ce7c7cb6339db73bd0b4da84aa65d86ce7e9a5bd338b52eb3c5960`

## 剩余门禁

保持 G5 PARTIAL / G5.2 ASSET SET LOCAL PASS。此增量须精确候选全量 CI、限定范围审查、Rebase 和准确主线复验。之后在唯一后续实施主题中迁移完整发行身份、离线 Service Worker、产品实验选择和 Manifest 级工作区；将固定多包样例实际接入唯一 Runner 并执行真实浏览器/Guest、故障和离线验收。不得将本次私有双制品校验当作正式注册或 G5.2 PASS。Stage 01/05 与 G6 未启动；不部署或发布，不宣称物理资源回收、峰值内存或通用沙箱防逃逸。
