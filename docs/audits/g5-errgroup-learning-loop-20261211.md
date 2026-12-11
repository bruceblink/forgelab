# G5 errgroup 真实学习闭环验收（2026-12-11）

**状态：LOCAL LEARNING LOOP PASS / PR CI AND MAIN ACCEPTANCE PENDING。** 本增量只处理 G5 的第一项 errgroup，不提前注册独立多包样例、Stage 01 或 Stage 05，不声明 G5 整体 PASS。

## 1. 准确基线与范围

- G4 已正式验收：[PR #54 回执](https://github.com/bruceblink/forgelab/pull/54#issuecomment-7625502081)、[Issue #46 回执](https://github.com/bruceblink/forgelab/issues/46#issuecomment-7625513822)。
- 受测运行时代码基线 main：`c1660c8488aeb7bd544484dbb3dc1d37246b0189`，Git Tree：`acc2cced7268527eac29bc98aecb5ba34211dbf3`。工作树先同步干净，再添加一个 G5 产品验收测试。
- 复用现有已验证静态制品和唯一 Runner v2，不改产品源码、Registry、Builder、Runner Contract、Go/Unkernel、环境锁、依赖、CI 或发布配置。实际 Chromium 159.0.8154.6，Node 24.22.3，pnpm 12.24.0，Guest 工具链 Go 1.27.4，Unkernel v0.3.0-261129-61519ce，固定 768 MiB / 1 vCPU。本地 Python 3.14.x 补丁差异按负责人决议仅记录，正式 CI 仍冻结 3.14.11。

## 2. 新增实际产品场景

`web/tests/browser/g5-errgroup-learning-loop.spec.mjs` 在真实 Vite preview 和 Chromium 上验证一条连续的学习路径，不用模拟 Guest、伪造结果或调用第二后端：

1. 读取产品实验说明与固定 starter，实际点击 Run Starter。
2. 检查真实退出码、四项失败和一项通过，打开测试证据与运行日志，核对其内容与结构化结果一致。
3. 在授权文件编辑器输入与固定解答字节不同的有效源代码（固定解答加教学注释）；通过现有权威 Manifest 与 moduleDigest 独立计算编辑后摘要，不把预制参考当作实际编译。
4. 实际重新执行，通过全部五项检查；同一制品、独立 effective module 摘要、不同 run_id、实际 compile/link/test、正常 Guest stop/Worker terminate。
5. 等待 IndexedDB 保存，导出工作区，并比对失败与成功的原始事件。重新加载页面，确认授权编辑与两条真实历史仍存在，不自动执行或恢复为当前成功态。
6. 使用全新浏览器上下文导入导出文件，检查身份及字节；导入的历史仅归于 historical.imported_history，当前 history 为空，没有 Worker 创建。显式运行导入源代码后，得到新的真实接受结果。导出时当前 history 仅包含新结果，历史记录仍独立。

## 3. 本地真实执行结果

命令：从 web 目录执行 `pnpm exec playwright test tests/browser/g5-errgroup-learning-loop.spec.mjs --reporter=line`。

实际 Playwright 1/1 通过，退出 0；全程三次新建 Worker，三次真实 Guest 运行，每次结束后观察到页面 Worker 数量为 0。总测试耗时约 1.2 分钟。以下是本次单轮观测值，不作性能基准或吞吐结论：

| 场景 | 真实退出 | 检查 | Host duration_ms | 输出字节 |
|---|---:|---|---:|---:|
| starter | 1 / TEST_EXIT | 1 pass, 4 fail | 23380 | 648 |
| 授权编辑 | 0 / accepted | 5/5 | 16878 | 353 |
| 新上下文导入后显式重跑 | 0 / accepted | 5/5 | 17981 | 353 |

三次各 4 个 compile units 均 compiled、1 个测试二进制 linked，实际 test 结果如上。三次均记录 guest_stop=stopped、worker_terminate=called；未测峰值 Guest 内存（null），不宣称物理 OS 回收。

固定 Manifest：`08b148cf77e2ef5e8b3d9b70446be371946f27d2948e1bb617dad860f0af77fd`。

Artifact：`a26e316450815efbb66e01ebb5080d242a971b42783fa0362e3804942cf45e55`。

Base module：`0df5ea4217806d10584abcb97ec2b38a8c47977a3f76b998fcdcd8ff3bd8e64b`。

Edited effective module：`1c3733f647a04311632e542c50fff3b3255919086a2538c290bef258cf130268`，两次编辑运行一致。编辑后的测试二进制 SHA-256 均为 `6ea3be95bdea80d09d690bde747791f84e2eec708fbff17046021afd9e9823d0`。

[机器可读原始终态记录](g5-errgroup-learning-loop-20261211.json) 从通过的 Playwright 原始日志中的唯一 G5_ERRGROUP_LEARNING_LOOP_PASS JSON 行提取，含完整三次结构化终态、真实 run_id、源/制品/工具链、编译和测试摘要、原始合并输出、资源及清理观察。不是人工合成结果。

## 4. 回归与既有证据边界

- staged Web 46/46、G1 341/341，零跳过，退出 0；保留的静态 inventory 40 文件再次独立校验，摘要与 G4 验收完全一致。本轮未重新生成制品。
- 准确基线 [主线 CI](https://github.com/bruceblink/forgelab/actions/runs/48811612676) 和 [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/48811612718) 原始日志已复核：真实集成 13/13、产品浏览器 26/26、负向生命周期 11/11、真实运行中 deadline、取消后重跑、输出 overflow、损坏制品拒绝、Worker Registry 授权、完整 HTTP loopback 离线冷/热缓存、更新/回滚及崩溃恢复均有证据。该增量只加测试与记录，不修改上述受测运行时代码；不把既有 CI 当作新候选的 CI。
- 新测试将学习闭环置入现有正向 Playwright 全量矩阵，预计正向 27 项、负向筛选仍 11 项，以实际日志为准。完整候选五项 CI、限定范围审查、Rebase 与准确合并 SHA 的 push CI 必须成功后，才正式验收 G5 首项 errgroup。
- 本次未证明独立多包/Stage 01/05 的 G5 产品验收、真实生产 HTTPS/Pages/Keystone、资源物理回收、跨标签强一致性或导入历史在再次刷新后独立持久化。没有发布或部署。

## 5. 证据摘要

私有 Sprite `g5-errgroup-audit/`：

- learning-loop.log：`c86346506bfbafe704ede076ee022d7b315803fd7811b3f70cbf978f208425d9`
- web.log：`edc0c6e27d38f066e48cec2b37b90b5ee45b8b43e7b2e5c6bfecc43a8031ae86`
- g1.log：`98ad6da7bbb1b4f796eccf4027aed806485dd18f2552fd335ebfe737b0bbc62c`
- inventory.json：`ae57675efc557fb49f15d01560f7963ce9300c645909d8ef75470da14e15f257`

受测新增测试 SHA-256：`c5abb1e3e47216c850d1e41a3aceeb9e6c02e4e1160b398dedbcc9323bc9f300`。

机器可读记录 SHA-256：`ccca91a021e8dac8ab3d56faac292655522b12e447b837a063a4c0d706c9c30f`。

下一顺序：仅在本增量完成正式合并与主线复验后，继续独立真实多包样例的 G5 产品验收。G5 整体仍 PARTIAL，G6/CORE_FROZEN 未启动。
