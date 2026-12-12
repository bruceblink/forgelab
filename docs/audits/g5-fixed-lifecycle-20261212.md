# G5.2 固定多包生命周期与退出证据（2026-12-12）

状态：LOCAL PASS / 正式候选验收待完成。准确基线 main `f3529e53ac3072373f3c764d69366d50c75f435a` / Tree `9a83ed438f9c0b0077c488bc33c32a8f3a5bf6e3`，[PR #59 最终验收](https://github.com/bruceblink/forgelab/pull/59#issuecomment-7643057380)。本增量仅增加实际浏览器回归与验收记录，不改变正式 catalog、Module Builder、Runner、Guest、UI、依赖、冻结环境或 CI 配置。

## 验收方法

新增 `web/tests/browser/g5-fixed-lifecycle.spec.mjs`。使用现行实际产品构建，固定注册身份 `g3-real-module-reference/candidate-20261209`，先独立验证原 Manifest 和完整 artifact 字节，核对实际终态、注册身份、编译单元、测试目标、检查、原始输出字节与清理状态。所有故障来自真实浏览器资源交付或真实正常取消按钮，不伪造 Guest、进程输出、终态、时钟、制品或授权编辑。

- compile cancel：MutationObserver 观测实际 Host compile phase（真实 Guest spawn 后的阶段通知），触发正常产品 Cancel 按钮。终态检查包含 interrupted 编译单元、未执行链接/测试、ABORTED、Guest stop=unconfirmed、Worker terminate=called；明确不能证明物理 Guest 停止。
- loading deadline：仅阻断实际固定 Manifest HTTP 请求，使用真实 1000 ms 请求超时。DEADLINE 后无 Guest 或编译/链接/测试；释放该次请求并移除路由，重新运行。不是繁忙测试进程 deadline。
- resource failure：实际 Manifest 请求 404、固定第一个 chunk 的等长字节破坏分别触发 MANIFEST_UNAVAILABLE、ARTIFACT_DIGEST。两次 Guest 均未启动，移除网络故障后使用原审核字节重跑。
- 每个场景均新建独立 Guest 恢复执行，检查原身份和 base=effective，7 编译单元、2 链接及测试目标、5 顶层检查成功，真实输出未截断且字节计数匹配；检查 Worker 数量归零及新 run_id，保存、导出、刷新后历史恢复且无自动执行。固定工作区 editor=null，不请求 starter/solution。正式固定源码未改变。

## 本地实测

Node 24.22.3、pnpm 12.24.0、实际 Chromium 159.0.8154.6、Unkernel、Go 1.27.4。复用准确基线已构建的实际双实验静态制品（44 文件，71,472,038 bytes，唯一 Worker assets/worker-v2-Hfnl0f8C.js），逐字节验证通过。固定身份：

- Manifest `a09c101044a01dc58acee341dc9960154cfe8163d733eda3f2904dc52e03beee`
- Artifact `64be0ae586e32b9a0bd65d95e69240898dcad91c718a2b3b848cecb1f3e26db2`
- Base/成功 effective module `975dcfb15c5dfd531e161dfae3a9db597b0a964b7731202216f135e251524a97`

实际新增测试 3/3、exit 0，三个 G5_FIXED_LIFECYCLE_PASS 记录；7 个不同 run_id / 7 个 Worker。下列为第一次完整专项测试的实际观测，非性能基准：

| 场景 | 初次结果 / 耗时 | 恢复运行 |
| --- | --- | --- |
| compile cancel | cancelled / ABORTED / 10,775 ms | exit 0 / 22,360 ms |
| loading deadline | timeout / DEADLINE / 1,008 ms | exit 0 / 22,406 ms |
| 缺失与损坏资源 | MANIFEST_UNAVAILABLE / 22 ms；ARTIFACT_DIGEST / 499 ms | exit 0 / 21,457 ms |

三次成功均检查 5/5、7/7 编译、2/2 链接及测试、真实输出 402 bytes，Guest stop=stopped，Worker terminate=called；未测峰值 Guest 内存。取消只确认 Worker terminate 调用及页面 Worker 归零，Guest stop=unconfirmed。加载超时与资源拒绝时 guest_stop=not_started，未声称启动 Guest。三组历史实际刷新恢复通过。

[机器可读记录](g5-fixed-lifecycle-20261212.json) 直接从第一次专项测试的三行真实 marker 提取，核对测试进程退出码、7 个唯一 run_id、状态序列、实际成功结果及清理。未重写或人工生成测试结果。JSON SHA-256 `6c6f3e558ac816a199453d959a3fddb063198becf4ee5e6059d0b25c7358bc2e`。本地 staged Web 46/46、G1 341/341、TypeScript 与静态验证均通过。现有负向 CI grep 实际发现 14 项（原 11 项加本次 3 项），无工作流修改。完整产品浏览器套件的独立复跑证据见下文。

## G5.2 退出覆盖与适用边界

- 阅读/执行/故障分析/重跑/保存导出、固定无编辑权限、工作区隔离：#58/#59 已正式验收，本次补齐实际固定负向历史与恢复；固定样例不要求或允许授权编辑，不以开放编辑替代固定验收。
- 断网与缓存身份：#59 两次真实离线 Guest、实际 9/9 资源摘要、固定损坏缓存拒绝、完整 HTTP 多世代矩阵已通过。当前测试不重复生成正式离线制品。
- 固定专属资源损坏、取消、超时与恢复：本次 3/3 实测；共同 Runner 的运行中 deadline（忙测试进程）、真实 64 KiB 输出溢出、native decoder 取消闭包与锁释放由既有 errgroup 正向/负向测试覆盖；固定模块正常输出实际 402 bytes，未篡改固定源码以制造忙循环或溢出。不能宣称固定样例繁忙测试进程 deadline 或固定样例故意输出溢出已实测。此处将通用故障语义作为共享 Runner 机制验收、固定专属测试作为注册身份和真实生命周期验收。
- 复用唯一 Builder、Registry、Supervisor、Worker 和 Unkernel Guest；无第二后端。现有正式 CI 必须全部复跑、从源重建双制品及完整 Python HTTP 矩阵。本地此轮未重新构建 Go corpus 或重新执行 Python HTTP 矩阵。

结论：固定专属生命周期增量本地 PASS；G5.2 退出候选须在准确 PR CI、审查、Rebase、准确 main CI 全部通过后形成正式退出回执。G5.2 当前仍 PARTIAL，禁止提前开启 Stage 01/05 或 G6。不扩大固定编辑权限或冻结配置；不宣称跨格式更新、跨标签全局互斥、物理资源回收、峰值内存、通用沙箱防逃逸、HTTPS/Pages/Keystone、生产发布或部署。

## 原始证据

私有 Sprite `g5-multipackage-preflight/`：

- fixed-lifecycle-local.log: `6cd8cdae755f8c46ac72f1afe1dbf0aaad20235cf9af21382c23da3a937648db`
- fixed-lifecycle-web.log: `a794410b5057a5d4d87d669553ba706118f5cc3c0101c7fd7c5927e843687515`
- fixed-lifecycle-g1.log: `21191b590158615619cdaef69733df2e3348f007c25d25cd4fefc5386c2e2a3e`
- fixed-lifecycle-typecheck.log: `e027921f3a96e2d33d52e695a87d556fab315d25bdd06721b497a068a6929e92`
- fixed-lifecycle-inventory.json: `ab4f3bccf5bc09291ef84930ee118db340fdcdb152f68a8196022559f07f43b3`
- 受测 test SHA-256: `2b6c26a4e7c6ee911df059b3dc775e59524fc4bcbd91ec5205722889ac201a20`

### 完整产品复跑

最终同一实际双实验产品完整 Playwright 30/30、exit 0（5.6 min），再次执行三组固定生命周期及全部原测试；实际共享 Runner 繁忙测试进程 deadline 后恢复、真实 65536 字节溢出拒绝均通过。独立负向发现列表14项；本地完整30项已经执行其中全部14项，不额外宣称独立负向 CI 分片已经通过。

- fixed-lifecycle-full.log: `cbc6a7612f629fdeed2ebfd702b808f27ee502456e687d02efdd7919a8fe89e3`
- fixed-lifecycle-negative-list.log: `0827e47fa903af3d9c19da3bee82f22e026b741b839a4f3e5ba0d01a1b95a206`
