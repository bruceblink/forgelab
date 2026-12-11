# G5.2 多实验离线发行身份验收（2026-12-12）

状态：LOCAL PASS / CI PENDING。已验收基线 main `cac148eca0825e4ab160142bbd42d9a0543d4718`，Tree `a2c8167d33d058b2598ad84e8ed13aca31d16bfb`，[PR #56 最终验收](https://github.com/bruceblink/forgelab/pull/56#issuecomment-7629693609)。唯一 G5.2 实施主题，不注册第二个生产实验。

## 变更与边界

静态 inventory 和 offline Manifest 统一迁移至 format 3，使用 `runners` 数组，不保留旧单身份字段或双格式解析。Runner Contract v2、冻结环境、目录和缓存预算不变。复用 PR #56 的 verifyRunnerAssetSet；实际静态校验及原子离线打包器的 CLI 仍使用唯一编译时 catalog，只有受信构建调用者（私有验收）显式传入审核集合。普通产品不能由磁盘目录或 inventory 获得额外授权。完整清单绑定所有摘要、分块、共享冻结运行时、单个 Worker 和可选编辑资源；固定候选 editor=null。新 Service Worker 拒绝旧 format 2、混合 envelope、重复身份、缺失/额外资源及跨身份引用，保留原字节验证、完整安装 marker、等待激活、ledger、缓存名与保守回收。旧 Worker 只服务其自身发行，不读取其他版本资源。format 3 为内部离线格式版本，非新 Runner 协议。未证明旧 format 2 至 format 3 的实际跨格式浏览器更新或生产 HTTPS/Pages。

实际 product catalog、UI、Runner Host/Worker/Guest、依赖、环境锁保持不变。新增测试加入原 Browser Runtime 正向矩阵现有 Offline artifact reliability 步骤，既有完整 HTTP 测试不删减；Python 测试按确切 errgroup 身份选取描述符。

## 本地实测

使用 Node 24.22.3、pnpm 12.24.0、原固定真实候选 corpus、实际 Chromium 159.0.8154.6。编译产物实际 40 个文件（47,237,971 bytes）的每个路径、长度、SHA-256 与 PR #56 本地清单一致，仅外部 inventory 元数据从 format 2 改为 format 3。TypeScript/Vite/静态校验通过。

新增 `scripts/tests/g5-offline-set.test.mjs`：6/6 通过、无跳过，实际复用正式静态校验与原子打包器（私有临时目录、真实双制品、原单实验 app JS）。实际打包后 47 文件，71,487,046 bytes；发行 manifest SHA-256 `ef624bc9d9111233161958856c10cef3044146b40044e329165e063c1b49099e`。两个候选身份、artifact/base digest 与 PR #56 保持一致。真实 Service Worker 解析函数 Node VM 负例，旧/混合格式、重复或空身份、伪造 inventory、缺失/额外命名空间、固定实验额外编辑资源、跨身份 chunk 引用、混合工具链、错误 manifest digest 均拒绝。真实 Chromium 使用正式离线启动器，完成实际控制器就绪；断网后读取两份 Manifest 和七个 chunk，9/9 SHA-256 与预期一致，服务端新增请求 0，观察到一个完整 release cache。不是第二实验 Guest 执行或产品注册验收。无全新 Guest。

此前两次直接注册的测试 harness 未获得受控页面，超时失败；保留原始失败日志，不能据此判定产品缺陷。改用项目真实离线 bootstrap 并通过正式打包器生成候选后通过；中间包装函数改写曾发生语法错误，已修复并完整复跑。最终 PASS 标记仅在实际浏览器观测完成后输出，以整个测试进程退出 0 为准。浏览器日志含未识别资源 404 提示；安装及验证断言均通过，不将未知路径作为验收资源。

其他实测：Web 46/46、G1 341/341、既有双制品 7/7、离线 manifest/浏览器许可证 6/6、最终 Pages 预览 1/1；所有上述进程 exit 0，无跳过。Python browser harness 语法解析通过。本地 Python Playwright 虚拟环境启动出现 segmentation fault（实际 Python 3.14.4，补丁差异经负责人接受，但不能计为浏览器完整矩阵通过）。本地不重装、不修改冻结版本或跳过正式门禁；完整 Python HTTP 离线矩阵、所有真实 Guest/学习闭环回归及正式冻结环境待 CI 复验。

## 原始日志摘要

私有 Sprite `g5-multipackage-preflight/`：

- offline-set-dual-browser-final.log: `29f29602c3022c6025a0f53dc662f630e42677f14279cb65866d7fe22ad62ae2`
- offline-set-dual-browser-before.log: `2b4bab3e7db517a89fbe649ac3243336124137313807db8f779d00f1489f2bdc`
- offline-set-dual-browser-before2.log: `3895088d06c0b122fb90e5adffc6df56c0791d34f79d19b4a48a35d5ce660267`
- offline-set-packaging-before.log: `321b79bbf36b54eaa59b75ec76327086284f4ef8a577d015db1cfdcf75909398`
- offline-set-single.log: `a46e1f4cca8e3cdab36e49c88c40b3249609d32ad966ad673861452bedd20b89`
- offline-set-pages-final.log: `22bc412abcd88e4b89452a576183afe1198f28dca776b182889cd27d2a561151`
- offline-set-web.log: `cbc0f318aae5d6799ccd5c4add17b9dd7a61fb1d7e9149f9cd0920cd2ad308ae`
- offline-set-g1.log: `ed33c895a5385b4524283207c9ae61e3e32b98325c5eab679ace97f003fe85a6`
- offline-set-stage.log: `d7c057ceb39910643fc8f2e863b0dfc45d92051df3e8fd8b383e4b5471ce2d34`
- offline-set-build.log: `3138d4833dd8f25180bc94f6ce33c8941ff588df752c75fd1067a4987595d6c3`
- offline-set-single-inventory.json: `6f1e9f97943046dafadf11feccdf4027bfa9abc7530040e419d5a12944717a58`

受测代码 SHA-256：
- .github/workflows/browser-runtime.yml: `203f7b6c3a1eb24e792ddf79f05e26a726107712512495f99872c79383722781`
- scripts/offline-manifest.mjs: `4028999f5d5bcfddc8ffbcf5889db358e768eab2fc035a801c2d8458f29f93e5`
- scripts/prepare-offline-site.mjs: `f331bc767198cbfde2417feb9cc1f5d497eff1278d11aefb94056c1a12a79501`
- scripts/tests/g5-offline-set.test.mjs: `28ebcd025334988fac98c72db9635f61681cc656e59af8ed827f8d1d3331d46e`
- scripts/tests/offline-manifest.test.mjs: `cacc40cce274d79c4c0a0da5bd899ac1ce050b36c23ed44e4ede151abd1b11a8`
- scripts/verify-static-site.mjs: `1ec6d92164dcd0087913b0cd25a95e05f1f368dbdcb5c9b6de8fabe0a59f2999`
- tests/offline-browser.py: `dda75b07a26772275dd618599cd36c5daa8393dc209e99eb157fded754ff0069`
- web/offline/sw.js: `054236d90ba7ddc6b3fb22a55924b6b7db1fa3bd5d7cce6b2d51ceb18d4c6643`

G5.2 PARTIAL。完整 CI 与准确合并 SHA 主线复验后，再实现产品实验选择、工作区隔离并原子注册第二候选。不提前进入 Stage 01/05、G6；未部署或发布。
