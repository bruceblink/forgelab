# G6 独立新 module：双修订私有候选与 Guest 验收

基线：`0759bc7d02641dc25d7ca6137971ae07a966f2d3`。仅工程验收增量。没有变更产品 Registry、现有四候选、生产部署、发布授权或核心冻结。

## 实际源码与私有制品

两个版本使用同一个 module 路径 `experiments/go-sample-summary`，但不是同一源码。版本一来自已合并主线 commit `4e9e48503fd8a0c32fcad4bce00e29e8169819d2`、root Tree `f937b979186f7432e55fc703af172756aff25996`、module Tree `dd209b815ad75645aefc5f2b15b80f33f67ab142`。版本二来自准确基线 commit `0759bc7d02641dc25d7ca6137971ae07a966f2d3`、root Tree `5c3a7e46b16ca5e3f4add44e95cad69fd639620a`、module Tree `a2162bafba87ca3253d1fe8373c20e882283f809`。完整路径、Git blob、字节数与 SHA-256 由两个源码 inventory 固定。

版本一的私有材料从精确 Git blob 获取，不篡改当前工作区。版本二通过实际共同 `reviewed_inputs.build_local_candidate` 入口，核对当前工作区与固定 Git 对象。将版本一的声明交给版本二工作区材料化入口会被拒绝，错误是 `input bytes differ`。

两次实际构建（Node 24.24.0 与准确 Node 24.22.3，均使用 Go 1.27.4）生成相同的私有制品身份，并得到 `G1_BYTES_VERIFIED`。每个版本有 2 个 package、6 个编译单元、2 个链接和测试目标、2 项检查、148 个归档文件、3 个分片。完整收据见 `g6-sample-summary-private-candidates-20261225.json`。

- 版本一 Manifest SHA-256：`47dc95ba87f6f68ada5e11d7961bd8c7ae35dbf8092de00423dcb8e0a4a84012`。
- 版本一 artifact SHA-256：`8a5fd9a29aacb8c958a17035f22e0e9b75818c0a8989708dc08eb276d204ac94`。
- 版本一 base module SHA-256：`966be1c5ad063e20d0579ab529acd1337c96d6927ca8f210ba59e06dd0c45e36`。
- 版本二 Manifest SHA-256：`40abc73f0aeed461272994d1c3d42c082de2b56209647d8bd8d2fa2c2f1904da`。
- 版本二 artifact SHA-256：`4a9de511ec1683eca273b6dc017a6c00f7f07769f21d8865531bb9cdadba73c8`。
- 版本二 base module SHA-256：`9be3a1ee5262cae87a9394ab523c124cbc960eb4a991c65993fc5ea5ec4549f9`。

分片 00 原字节相同，故不能构成串用负例。分片 01 为相同尺寸的不同字节，版本一 SHA-256 为 `b06131d5850e5b684211c990276b333081de866aab0f4ee3ddc1bf5d8de0c4f6`，版本二为 `89172b6796f6d2bb0088e7a9dd8d1a982d5dd499b539add66487c90e5ec4012d`。负例使用该分片。

## 私有 Browser Runtime 验收契约

测试以实际 Supervisor、AssetCatalog、WorkspaceSelection、源 Worker v2 和固定 Unkernel SDK 运行。通过仅存在于本地回环服务的私有测试目录，原产品 Registry 四项保留，另外加入两个私有绑定。不存在产品注册动作。

六个用例：版本一正向、版本二正向、版本一 Manifest 串入版本二、分片 01 双方向串用、版本二复跑。正向要求真实 Guest 中验证 Go 1.27.4、编译、链接、测试、结果摘要、清理；负向要求在 Guest 启动前拒绝、报告稳定错误码、终止 Worker。工作区三类身份 key 均不混用。该 key 测试不等于真实 IndexedDB 或离线 Service Worker 验收。

实际下载官方 Go host archive SHA-256 `7226736c2339719cda28fbf3a54d71aa63bcefe376e98cef00034268dab24840`，目标 Linux ARM64 archive SHA-256 `3392582988a273a87ab5043ee1b2c9c17a2c3c00580bf9326c47a2e0aaaeac92`。按原始锁获取 Unkernel。官方 Playwright CDN 返回 HTTP 403；本地浏览器改用可核验的 Google Chrome for Testing 官方地址上的 Chromium Headless Shell 159.0.8154.6，Playwright 1.65.1 从受审核版本安装。Python 3.12.16 不是冻结 3.14.11。本地结果只是局部证据，不等同冻结 CI。

复现：

```sh
TMPDIR=/tmp python3 -B tests/build-g6-sample-summary-candidates.py /path/to/go1.27.4.linux-arm64.tar.gz /tmp/g6-private-pair
node web/tests/g6-sample-summary-private-guest.mjs /tmp/g6-private-pair web/public/vendor/unkernel
```

私有构建脚本拒绝已有输出目录。浏览器脚本默认使用项目锁定 Playwright；本地可通过 `FORGELAB_G6_PLAYWRIGHT_ENTRY` 和 `FORGELAB_G6_CHROMIUM_EXECUTABLE` 指定已验证的安装路径，Node 和浏览器版本仍需匹配锁文件。Browser Runtime CI 增加同一独立验证，保留之前全部产品与离线门禁。

## 验收结论

准确构建字节闭环已通过。真实 Guest 私有双修订用例 6/6 通过，退出码 0，终态 `G6_PRIVATE_SOURCE_PAIR_GUEST_PASS`。实际记录原字节归档为 `g6-sample-summary-private-guest-20261225.jsonl`，SHA-256 为 `6f3e66374c1bc310f03016ec412e46c788b7d1db6044e4d7a7837ecd90d93160`。

- 版本一、版本二及版本二复跑：`succeeded`，真实工具链验证、六编译单元、两链接与两测试目标、两项检查全部成功，Guest 停止、Worker 终止。
- 版本二包含实际极值子测试 `TestFormat/extremes`，版本一不包含。复跑的编译单元和测试二进制摘要与首次版本二一致。
- 串用 Manifest：`MANIFEST_DIGEST`。双方向串用不同的分片 01：`ARTIFACT_DIGEST`。三个拒绝用例均在 Guest 启动前拒绝，工具链未运行，Worker 终止。早先发现分片 00 原字节相同，首次测试过程取消；该过程不计入任何通过用例。
- 三类工作区 key 均由准确 Manifest 摘要隔离。无跨修订 key 混用。21 份固定 SDK 文件全部验证。测试期间没有外部浏览器请求和页面错误。

准确 PR 与 main 完整 CI、编译后产品 Worker、真实工作区持久化与离线静态分发、产品注册及发布闭包尚未验收。G6 保持 PARTIAL。
