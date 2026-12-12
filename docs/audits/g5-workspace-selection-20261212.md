# G5.2 实验选择与工作区隔离验收（2026-12-12）

状态：PRIVATE PRODUCT PASS / CI PENDING。准确基线 main `6f2a37a897d4712119bbcf9e8236e224c504eadc` / Tree `5b5f2b25074f35d266717740b1b9c8170c382a23`，[PR #57 最终验收](https://github.com/bruceblink/forgelab/pull/57#issuecomment-7637381039)。本次为 G5.2 第三增量，未扩大正式产品 Registry。

## 实现与边界

唯一编译时 catalog、Supervisor、Worker、Guest 不变。新增工作区选择组件，仅按审核 Registry 中的准确 Manifest SHA-256 解析实验，拒绝未知身份、重复摘要、非受信绑定。默认 errgroup 兼容原 #home/#console/#admin 路由；非默认工作区使用视图/Manifest 摘要的 hash。每个 document 绑定不可变实验，实验切换等待当前保存队列完成后刷新页面。保存失败不切换，运行期间及加载中拒绝跨实验选择，手动 hash 更改经同一门禁。首次访问未知身份显示错误，不启动实验。按真实 Registry 渲染选项和实验列表，不虚报计划中实验已注册。

IndexedDB workspace-v2、旧 fallback、pending 恢复键分别以 Manifest 摘要区分，保留原 errgroup 格式和恢复优先级。固定模块没有授权编辑，工作区 edit=null，请求 edits=[]；UI 不加载或暴露编辑资源，拒绝带编辑的固定工作区导入。当前工作区只恢复对应身份的历史，外来记录仅保留为历史导出内容；旧无身份全局历史只归默认工作区。保存、恢复、导入、重置均按当前身份处理。界面目前支持零或一个授权编辑文件，未扩大为通用多文件编辑器。不宣称跨标签强一致性、跨 document 全局执行互斥、导入历史再次刷新后的独立持久化、在线鉴权或物理资源回收。

## 本地实际验收

使用现有真实审核 corpus、Node 24.22.3、pnpm 12.24.0、Chromium 159.0.8154.6、Go 1.27.4、固定 Unkernel。新增 `scripts/tests/g5-workspace-selection.test.mjs`，在独立临时目录复制实际产品源码与固定依赖，使用同一个 Builder 的双候选 catalog 构建真实产品，校验静态文件及两份制品，环回 HTTP 服务并拦截外网访问。该私有构建实际 44 文件、71,472,038 bytes，唯一 Worker `assets/worker-v2-Hfnl0f8C.js`；未替换正式产物。

最终真实 Guest run_id `a93e9ecd-e5ce-4c40-8acf-d6d4c6117a88`，耗时 23,455 ms（单次观测，非性能基准），exit 0/accepted，7 个实际编译单元、2 个链接/测试目标、5/5 检查均通过；toolchain_verified=true，base_module_sha256 与 effective_module_sha256 相等，Guest stop=stopped、Worker terminate=called，1 个真实 Worker，终态后页面 Worker 数为 0。未运行模拟结果或宿主后端。

- Manifest：`a09c101044a01dc58acee341dc9960154cfe8163d733eda3f2904dc52e03beee`
- Artifact：`64be0ae586e32b9a0bd65d95e69240898dcad91c718a2b3b848cecb1f3e26db2`
- Base module：`975dcfb15c5dfd531e161dfae3a9db597b0a964b7731202216f135e251524a97`

实际浏览器验证：errgroup 编辑草稿保存，双存储失败拒绝切换；固定模块不请求 starter/solution，不允许编辑；跨身份和带编辑的固定草稿导入拒绝；运行中选择与手动 hash 切换拒绝；固定终态刷新后恢复；主库不可用时仅固定 pending 键保存，刷新恢复后再次独立切换；固定重置只删除自己的主记录与 fallback，不影响 errgroup 草稿；未知身份首次导航拒绝、现有页面无效 hash 恢复。测试退出 0，marker G5_WORKSPACE_SELECTION_PASS；此为私有双候选产品构建真实 Guest，不是正式产品注册/发布。

现有正式单实验产物 TypeScript/Vite/静态校验通过，40 文件、47,244,896 bytes，原执行 Worker `assets/worker-v2-Cf7MZiKG.js` 保持。完整真实产品 Playwright 27/27、G5.1 三次 Guest exit 1/0/0、checks 1/5、5/5、5/5；实际取消、deadline、输出上限、历史与存储恢复均通过。Web 46/46、G1 341/341；双制品暂存与离线集合 13/13（7+6），实际 Chromium 单发行缓存、9/9 离线资源读回、0 网络请求；offline/notices 与 Pages 预览合计 7/7（6+1），全部退出 0。此轮未执行完整 Python HTTP 矩阵，也未验收旧 format 2→3 跨格式更新、正式双实验离线 Guest 或真实 HTTPS/Pages。正式 CI 仍须验证全部既有门禁；正向产品步骤新增私有测试，无旧门禁删减。正式环境锁、依赖及原 Runner 不变。

## 可核查原始证据

私有 Sprite `g5-multipackage-preflight/`，以下为实际日志及清单 SHA-256：

- workspace-selection-private-final.log: `57eb8584fde4dafbf196b66a70a17e37ac0e8fbdcac24d545b225f4c0cd4a634`
- workspace-selection-product-full.log: `10d5fc3fb7ce9140f7d399be5c2bfd2cbd11e5520f594b6dbbfd8466e9c4bb1c`
- workspace-selection-web.log: `e8b29640c5b6198d5c68385cbcc63f9f8418ba3a82e683a3d0824d64327e366c`
- workspace-selection-g1.log: `ba6210d140be8d084a60b7693f8ea45f31f8b4efd228a3888da00b5ae930851c`
- workspace-selection-build.log: `377733bf5b8a0e6e20fa5d2820ebb3d95ddccad0da0846fabfd52d1ae98afa2c`
- workspace-selection-offline-set.log: `761d8b8f5b59d137948b29168b0e743fd5c9469311e6bdfea1fe54cf35525d05`
- workspace-selection-offline-regression.log: `f8e97f8bb034236d5328cb878faa57e9afb230e4a5604f07364ade30623e9872`
- workspace-selection-inventory.json: `d63d4433c86db9a505cada272b89ba416e70e04cacffad6fcaf972b0ee426647`

受测源文件 SHA-256：

- web/src/main.ts: `e8b98412bde8c7ea037976245623f408aadcf05f2917207b8a0cdd93bac8d5e5`
- web/src/runtime/product.mjs: `c7525b8b902604f1c27cd36c6f2191f1cfd073b655d29c3b52e7e0d8ea4e8886`
- web/src/runtime/workspace-selection.mjs: `7071aa556d47668cd2b74a532630da4d23170727451c6a1c6dc308e6e4db163c`
- web/src/style.css: `2f6a10309ca01e588d3e5552a2158656922532806ef9ccd8b9c25a7ec3056198`
- scripts/tests/g5-workspace-selection.test.mjs: `282e8f9e7d2440b5f5e50f06bd6fdd1de32b1678fdb053835b8746324c6a8bc0`
- .github/workflows/browser-runtime.yml: `1906a34b98af44aff8b8c14f9f9116766af7adbba1d1accbbe64e668b4b731b4`

结论：G5.2 私有产品选择/工作区隔离实测 PASS；完整 PR/主线 CI 通过后，按唯一主题原子接入第二实验并完成正式产品验收。不提前进入 Stage 01/05 或 G6。不发布、不部署，不宣称峰值内存、通用沙箱防逃逸或物理资源回收。
