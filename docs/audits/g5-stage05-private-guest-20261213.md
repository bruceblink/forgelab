# G5.4 第二增量：Stage 05 真实私有 Guest 预验收

基线：d605b6185a4e6de7d369f7b7f68ecc0c11bc9e49。前置 [G5.4.1 正式验收回执](https://github.com/bruceblink/forgelab/pull/63#issuecomment-7662142974)。状态：LOCAL PRIVATE GUEST PASS / G5.4 PARTIAL / NOT REGISTERED。

## 实施及隔离

在现有真实 Chromium/Unkernel Guest 集成测试中增加显式 --stage05-private 模式，沿用同一 Supervisor、Worker 源码、固定 Runner Contract v2、Module Builder 与已审核输入。私有 loopback Registry 可包含四个候选；产品 Registry 仍严格为三个实验。实际编译后的产品 Worker 拒绝完整且未经产品注册的 Stage 05 binding，未启动 Guest。无产品 catalog、产品运行时、冻结工具链、执行期限、内存、输出限制或发布配置变更。

本地复用 G3 cold-a Stage 05 审核制品以及此前审核的三个候选，重新核对完整 Stage 05 G3 验证摘要、固定源码身份、Manifest、制品分块及实际 Guest 证据；本轮没有重新从源码构建全部四个候选，正式正向 Browser Runtime CI 将从固定 checkout 重建后执行原有 19 项集成及新增五项私有 Guest 测试。产品装配选择保持原有三项。实际四候选输入下现有三实验制品集合回归 7/7 通过。

## 实际执行

Chromium 159.0.8154.6、Node 24.22.3，全部 21 个固定 Unkernel SDK 文件通过核对；实际 Guest 内 Go 1.27.4 工具链验证通过。固定 Stage 05 Manifest b5e13e8b94a521ee41ca015d4cdcd7aa4ee342e6bd63b0727489712b9527ff90、Artifact 16c15913e97b7a924e9b1ced01d81872f43f3619ce3989b7204d07775d753c7f、Base Module 0ac2137b1d85fde8e457b1c160233a9c5821124f8d30c28e7f0803fd29841ab4。

| 场景 | 真实终态 | 耗时（ms） |
| --- | --- | ---: |
| 私有 Stage 05 完整执行 | succeeded / exit 0 | 96513 |
| 实际产品 Worker 拒绝未注册 Stage 05 | failed / RESULT_INVALID | 844 |
| 私有候选分块篡改 | failed / ARTIFACT_DIGEST | 233 |
| 编译阶段取消 | cancelled / ABORTED | 7887 |
| 取消后新 Guest 完整重跑 | succeeded / exit 0 | 94673 |

五个独立 run_id；两次成功各 21 个编译单元、7 个链接与测试目标、47 个检查全部通过，编译单元和测试二进制逐项 SHA-256 一致。成功输出均为 34683 bytes，未截断；实际终态 guest_stop=stopped。WAL TestRestartAfterProcessExit（实际子进程写入并退出、随后重新打开）、TestCrashEveryByteThenAppend、table TestCRUDAndRestart、TestConcurrentInsertSingleWinner 均通过。此处为冻结上游测试覆盖的实际 Guest 行为，不代表跨 Guest 持久化或所有故障模型已经验证。取消实际 guest_stop=unconfirmed，Worker terminate 已调用，未宣称物理回收。未测量实际峰值 Guest 内存。两次成功分别用时约 96.5 与 94.7 秒，相对 120 秒期限仍有余量，但本地两次结果不是跨机器性能保证。

[机器记录](g5-stage05-private-guest-20261213.json) 包含真实终态摘要、所有成功编译与测试目标摘要、47 项检查、资源数据与原始日志 SHA-256。源码准入及产品隔离的既有门禁保留；正式 CI 仍须从源码重建并复验实际 Guest 和完整浏览器矩阵。待普通审查、PR CI、Rebase、准确主线 CI 与退出回执。之后进入 Stage 05 正式产品注册与实际离线及生命周期验收；不提前标记 G5.4 PASS 或启动 G6。不发布、不部署。
