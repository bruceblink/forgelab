# G4 Worker Registry 授权闭合：候选验收

日期：2026-12-11。跟踪 [Issue #46](https://github.com/bruceblink/forgelab/issues/46)。基线 main fe22659626919b331405927475841c08ae527100，Git Tree c7396512d44b1658c33f7dc0f048469cdb8eb9a8。PR #49 主线五项作业已通过。

## 实际缺陷与修复

[既有诊断](https://github.com/bruceblink/forgelab/issues/46#issuecomment-7613412991) 已确认产品 Worker 从消息提供的 binding 构造授权范围，未独立核对固定产品 Registry。完整制品一致性不能代替 Registry 准入。此次仅修复现有 Runner Contract 第 4 节的实现缺口，不增加执行协议、实验注册或平台功能。

- Worker 在初始化时独立快照构建生成的 catalog；Host 与 Worker 使用同一编译期固定数据来源，消息不能增加或替换条目。
- 复用 validateRequest 获取授权条目；比较完整 binding 的规范化内容；后续 Manifest、Artifact 及有效源码校验只使用授权条目。未知身份及矛盾内部派发返回既有 RESULT_INVALID，不启动 Guest 或 SDK。
- Host 接受这一现有错误码的 preflight_failure 消息，保持唯一终态、结果验证、退出码及清理证据。
- 私有多包集成测试在启动 loopback server 前生成固定测试 catalog 模块，使用同一 Worker/Guest 实现，不在产品构建注册测试候选。
- 同一集成测试额外加载实际构建的唯一产品 Worker，覆盖未注册有效候选、同身份矛盾 binding 和合法注册解答。

## 本地验证

实际 Node.js 24.22.3、Chromium 159.0.8154.6、固定 Unkernel 与 Go 1.27.4 ARM64 工具链。TypeScript 与静态产品构建/校验成功；静态制品 40 项，总大小 47,237,592 字节。产品 Worker SHA-256 9bbbdf4a35ef436df7f6ff0e4de420de80f92d0f879f5ce307d4abbde431952b。

- G1 Node 341/341；Web Node 43/43（含新增 2 项测试，其中 Worker 负例测试覆盖 6 个派发变体）。无跳过。
- 实际 Chromium/Unkernel 集成 13/13，既有 10 个场景全部通过，新增 3 个实际产品 Worker 场景通过。
- 实际产品浏览器全量回归 22/22（7 项存储、10 项产品/生命周期、5 项工作区），真实 deadline 60004 ms，输出保留上限 65536 字节；连接传输中断后确认完整日志、PRODUCT_EXIT 0 与进程结束。
- 未注册有效私有候选：RESULT_INVALID，Guest not_started，退出码 null，无执行阶段；Worker 实际仅发 preflight_failure 和 done，927 ms。
- 注册身份下矛盾 binding：同样在 Guest 启动前拒绝，878 ms。
- 合法注册解答：实际编译、链接、测试成功，退出码 0，全部检查通过，Guest stopped，Worker terminate called，16410 ms。

集成执行的连接传输中断后，通过完整日志、退出码 0、最终 13 场景通过摘要及测试进程结束复核结果，不以中断的传输响应作为成功证据。

本地复跑（先按冻结环境生成实际私有 corpus 和静态产品）：

```sh
FORGELAB_G4_PRODUCT_PUBLIC="$PWD/web/public" node --test web/tests/g4-supervisor.test.mjs web/tests/g4-asset-catalog.test.mjs
node --test runner/contract/tests/*.test.mjs
(cd web && pnpm run build)
node web/tests/g4-runner-integration.mjs "$CORPUS" web/public/vendor/unkernel
```

Sprite 私有原始日志 SHA-256：
- g4-worker-registry-node.log: be438b1e6a1210b748c18edcda2b8eaca21879c8cea149adf2222e9d1b98c39a
- g4-worker-registry-contract.log: e69eb82c37a7faeffb66829980d0160988623b6779acc46709670a925f0f19c5
- g4-worker-registry-build.log: cb50338a525df0c9c8a8348c6b8115d125e687f0800e2d4e969dba100ed44456
- g4-worker-registry-integration.log: 354017e297144168b80d991d8b45f46f114116b5ec8853099e389ada60dd0412
- g4-worker-registry-product.log: f5a842ac87e6fcd59a273bb6b3b0d1809ddb28450816ba83504472cc361d8f9d

受测源码 SHA-256：
- web/src/runtime/supervisor.mjs: c73ae44a86565e506ddcee4a8665996f6ce1e7870ca13a174020c447e308a9ee
- web/src/runtime/verified-guest.mjs: 9d4b8e157e0bf3ea5b5c6475c319e70abaa3e2212262cedc8bdd297f65623ccf
- web/src/runtime/worker-v2.mjs: 8e159369d1eca7ed19509ed97b8a28b18a7374ac55b2b807dd7dd2e240b93b09
- web/tests/g4-runner-integration.mjs: 5649fafe2382c012c10166420b188316a7d731c7d7bd86c75983a277572cb0da
- web/tests/g4-supervisor.test.mjs: 6768480aad685d91e68abcb6ba50fc75358c97dca07a3693903c1610d1c7fa2a

## 范围与剩余门禁

不证明操作系统逃逸防护、物理资源回收或真实部署。强制终止 Guest stop 可为 unconfirmed；契约不要求无法观察的 OS 物理回收作为 G4 门禁。保持原环境锁、依赖、预算和 Schema。完整 CI、独立代码审查、Rebase 与主线复验尚待本增量完成。PR #49 的 fallback-only 重置问题仍未修复，将按 WIP=1 顺序处理。G4 PARTIAL；G5/G6 未开始；不发布、不部署。
