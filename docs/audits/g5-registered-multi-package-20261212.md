# G5.2 正式双实验注册与真实产品验收（2026-12-12）

状态：REGISTERED PRODUCT LOCAL PASS / CI PENDING。准确基线 main `e36a2a4702df465c43efac0d982c9e0b0fb6e8d7` / Tree `a9127bee854bd2009fc00e74b1f375bcb93baa51`，[PR #58 最终验收](https://github.com/bruceblink/forgelab/pull/58#issuecomment-7641833042)。G5.2 第四增量，不部署或发布。

## 实施范围

默认构建及正负向 CI 均由同一个 reviewed_inputs.py/Module Builder 生成审核双制品；移除单实验 product-only 构建入口。stageRunnerAssets 只选审核双制品、确定性生成唯一编译时 catalog；安装器逐字节核对已提交 catalog，静态/离线验证依据完整 catalog。Host/Worker 各自使用同一编译时 authority，保留原 Supervisor、Worker、Guest、环境锁及依赖。原 errgroup binding 原字节语义不变，固定多包样例 editor=null。私有子集仅供拒绝/校验测试，不是生产可选构建后端。通过真实产品构建（不是复制源码替换私有 registry）测试工作区与离线运行。

本地复用先前已审核的实际 corpus，通过本轮正式暂存器、生成 catalog、原安装器（固定 SDK 和 Go/x-sync notices 校验）及 TypeScript/Vite 构建；未声称重新生成整个 Go corpus 或本地冻结 Python 门禁通过。正式 CI 仍从源码完整生成并验证实际制品。构建实际 44 文件、71,472,038 bytes、一个执行 Worker assets/worker-v2-Hfnl0f8C.js，两个候选精确摘要不变：

- go-errgroup-cancellation/v2: Manifest 08b148cf77e2ef5e8b3d9b70446be371946f27d2948e1bb617dad860f0af77fd；artifact a26e316450815efbb66e01ebb5080d242a971b42783fa0362e3804942cf45e55；base 0df5ea4217806d10584abcb97ec2b38a8c47977a3f76b998fcdcd8ff3bd8e64b。
- g3-real-module-reference/candidate-20261209: Manifest a09c101044a01dc58acee341dc9960154cfe8163d733eda3f2904dc52e03beee；artifact 64be0ae586e32b9a0bd65d95e69240898dcad91c718a2b3b848cecb1f3e26db2；base 975dcfb15c5dfd531e161dfae3a9db597b0a964b7731202216f135e251524a97。

## 实际本地测试

Chromium 159.0.8154.6 / Node 24.22.3 / 固定 Unkernel Go 1.27.4。多资产 7/7 + 正式工作区 1/1，最终独立复跑 8/8 exit 0。工作区实际固定 run 1488155a-f9e8-4793-ae49-c3d15a07c797、22,054 ms，7 编译单元、2 测试目标、5/5 checks、exit 0，Guest stop=stopped、Worker terminate=called、终态页面 Worker=0。六项隔离断言均 true，生产编译 catalog 与审核集合相符。保留固定编辑拒绝、失败保存、跨身份导入、独立 pending 恢复/reset、运行中 hash、未知身份拒绝。

实际组件集成 14/14，新增实际 product-fixed 成功。原多包未注册负例已因正式接入而改变：使用同一真实固定 artifact 的测试专用 alternate revision unregistered-test-20261212，经完整 verifyBinding/verifyArtifact 验证且 Host admission 合法，再向实际编译 Worker 请求；该 revision 不存在于生产 catalog 或私有 Worker authority，实际 RESULT_INVALID、Guest not_started，矛盾 binding 仍同样拒绝。已注册 fixed/solution 都 exit 0；未删除原取消/重跑、tamper、编辑负例、清理等测试。

离线集合 6/6 最终复跑 exit 0。实际正式构建经同一 packager、正式 bootstrap 与真实 Service Worker 安装，47 文件、71,497,951 bytes、发行清单 SHA-256 9d30168263bd514cd98b374d7c1bc8cca7a494928aafa55fd8bcc476115d77b2。9/9 Manifest/chunk 实际读回、长度及 SHA-256 验证。服务端在安装后断开所有网络响应，browser context offline=true，实际完成两次独立 Guest：
- fixed: run 1c638514-ccb9-456d-85a7-2994c7dc0981，22,851 ms，7/2/5，exit 0，base=effective。
- errgroup solution: run ee1f2b93-a948-4f20-a84f-280984c270d9，17,688 ms，4/1/5，exit 0，effective 4b8d2b450a55155f759814e9ddd32d30b55b5e5375bd8806a2e5b756f93f0cc8。
- 两次均 toolchain_verified、Guest stopped、Worker terminate called；第三次在测试专用缓存中修改固定分块等长字节后实际 ARTIFACT_UNAVAILABLE，exit null，Guest not_started、Worker terminate called、无 compile/link/test 执行，Worker 总数3、终态页面 Worker 0。未跨身份或跨发行取资源。
- 最终服务端记录 8 次 /offline-sw.js 浏览器级更新探测，全部断开；应用资源请求0、成功响应0；原始资源读回阶段亦无请求。此前一次成功实测为7次探测、21,465/16,233ms；最终日志分别记录实际尝试和成功响应。初次断言错误地预计 corrupt-cache 不创建 Worker（合法请求先建 Worker 后读取 artifact，修正为3个且拒绝场景无 Guest）；第二次只用 context offline 导致浏览器级 update 请求到达服务端，改服务器强制断网并明确记录，保留两次失败日志，不把失败报告为通过。耗时为单次测量、非性能基准。

原正式产品真实 Chromium 浏览器 27/27（完整 G5.1 学习闭环、取消、deadline、overflow、存储恢复）；Web 46/46（staged 双身份均验证）、G1 341/341、manifest/notices/Pages 合计7/7；TypeScript/Vite/静态 PASS，均无跳过。本地未重新运行完整 Python HTTP 矩阵，正式 CI 必须补足；正式 CI 需复跑所有旧门禁及新的实际双实验测试。保持 [CF-Pages-Skip]。G5.2 整体 PARTIAL，待准确 PR CI、Rebase、push CI 及最终验收；不把此本地候选当成已合并或已部署。不宣称固定产品所有独立生命周期场景、跨格式实机更新、跨标签全局互斥、物理回收、峰值内存、通用沙箱防逃逸、真实 HTTPS/Pages/Keystone 已验收。不提前进入 Stage 01/05 或 G6。

## 可核查证据

私有 Sprite `g5-multipackage-preflight/` 原始日志及静态清单 SHA-256：
- multi-registration-stage.log: `e442fddb09b7588103d9adf2d046c2ac757b830f5828934c104cad05e9adcfa9`
- multi-registration-build.log: `584fc714e8271902e30ac650e0460ce0a3cf3152960f464e9da277b6a45820a3`
- multi-registration-product-before.log: `e2080326dc879fcb3067f4f67dd2b548030b63748ce896f160a20d25ae56dc64`
- multi-registration-product-before2.log: `f00733d6c36fe777e125f193ef6474797745d2109d501dcd3f9a2dcc00b01d04`
- multi-registration-workspace-final.log: `796939ee9ff190fdd59d804954e5dc726a0defc817d532a00512dfc75219ffd7`
- multi-registration-offline-final.log: `67d8d06ec2b561a5c5d88fe2fbfa77e51d409b1f4d8dd17f290c059568d15ae5`
- multi-registration-offline-metric.log: `7bef58b4c1994a82150d9287a07ab4785db07e23ca2e1ca1a5a7c39215f1ed12`
- multi-registration-integration.log: `d5b56a0299e968276fe29fb61778072ece3fe62f6d65ab5f6a4cc79cba649a5b`
- multi-registration-web.log: `3a8bf7f178e0ad0e7df7b77239b4548efa2f39525d09d28ad274dff27083744b`
- multi-registration-g1.log: `f419f03d7f9155557c0630cb20a0be91bd3274e1bf055ca48f52f7b338bda016`
- multi-registration-offline-regression.log: `9626b7afbdafe0a120ae083955d69e2a64047afc638779ada7a1c1016a9d0efd`
- multi-registration-product-full.log: `65b672bc9f48cd2a850bd273ba12c9e51c3893e30975012ceac4c62cd73ae2eb`
- multi-registration-inventory.json: `ab4f3bccf5bc09291ef84930ee118db340fdcdb152f68a8196022559f07f43b3`

受测源文件 SHA-256：

- .github/workflows/browser-runtime.yml: `c0e5ce7ddda4b090bf6cca5deb19509245266f7af51b1b2aeaa02f7baef52cc4`
- runner/builder/reviewed_inputs.py: `ba0de9b15f88dd540094dd85c3c881b6d08c37118509d556c267a5f4085ebc9c`
- scripts/build-browser-assets.sh: `6d639e5e41aa304784f8df9f3e074a583923e954bbd3018f7d31df091b8a96f4`
- scripts/stage-runner-assets.mjs: `f8c38c942fe867272610b54388133a72951dbc8fbb44e6c98698b7d61667c1cb`
- scripts/tests/g5-multi-assets.test.mjs: `07158802fd09372ff9ed641ac45c6b9d139e36623f3fe5fd82972f47de103183`
- scripts/tests/g5-offline-set.test.mjs: `ad1771ae1cfc653835334dd96f4a5b941287d8e699650bb8fb12f2de76777e2d`
- scripts/tests/g5-workspace-selection.test.mjs: `0474d39cc6ecbeea911cac1a0ffa5840f31db5e0d4d78002a633f18c059614e9`
- scripts/verify-runner-assets.mjs: `6939cb7c3a2f62c83a9467bfbfc44b585d8273d55f0cd4a94dacc2cd6911c146`
- web/src/runtime/catalog.generated.mjs: `7203c7b53e795b6b1c1592c8fbd47b2c015a2206d0c0b17629c17f298dab7ef4`
- web/tests/g4-asset-catalog.test.mjs: `c6e06f5a58d4f70de68ee4c5857af86c942ec8e9557f10e6ee55d36f1f8be09e`
- web/tests/g4-runner-integration.mjs: `571bc083c0387001b56b780ed395a322802e7802cc2a1bf2fafe579bd7eed35c`
