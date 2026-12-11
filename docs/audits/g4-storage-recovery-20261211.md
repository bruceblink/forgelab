# G4 异常存储恢复：候选验收

日期：2026-12-11。跟踪 Issue #46；基线 main 5a4f0721af9c2f59a32599a063a88cab997798d0，Git Tree 9961139c9315e4590866cb4e2d2b81f56d0a9848。PR #48 已合并且主线五项 CI 已通过。

## 修复范围与恢复规则

原实现只在 IndexedDB 读取失败时读取 fallback。IndexedDB 恢复后可能忽略此前未提交的草稿；保存或重置失败时也可能报告成功。本次只修改产品工作区的异常恢复，不修改 Runner v2、构建依赖、环境锁、IndexedDB schema 或 v2 工作区 payload。

- 新失败写入使用单独的 manifest-bound pending 键；有效 pending 优先恢复。旧 fallback 没有提交顺序证据：有效主记录或 pending 存在时，将旧副本保留供导出，不自动覆盖。否则尝试恢复合法旧副本。
- 已有 pending 时先更新它，再提交 IndexedDB；提交成功且 pending 内容一致才清理。恢复记录更新失败时拒绝继续提交。清理失败明确报告，不伪造成功。
- 双存储失败保留内存草稿并提示导出；失败重置不清空内存状态。导入、重置与活动执行互斥；写入队列不因一次失败永久中断。
- 已有历史记录保持展示/导出用途，不作为运行验收输入。

## 实际本地验收

Sprite 中使用 Node.js 24.22.3、pnpm 12.24.0、Chromium 159.0.8154.6。生产静态构建（含 typecheck 和静态制品校验）成功。Chromium 使用真实浏览器存储；通过测试注入实际事务中止、localStorage 配额异常及清理异常，不宣称硬件掉电实测。

- 新增异常存储回归 7/7，既有工作区与历史草稿隔离回归 6/6；最终浏览器复跑合计 13/13。
- G1 契约 341/341，Web Supervisor/制品 41/41，均未跳过；本次未修改上述受测模块。
- git diff --check 通过。最终 CI 与独立审查为合并门禁。

本地复跑：
```sh
cd web
pnpm run build
pnpm exec playwright test tests/browser/storage-recovery.spec.mjs tests/browser/workspace.spec.mjs tests/browser/product-v2.spec.mjs --grep 'workspace|legacy drafts'
```

Sprite 私有日志 SHA-256：
- g4-storage-build.log: fb1e5dd24afa930337a86cf3b40f3c77fd1ed417e0fff18ddf73c3ecc95e9397
- g4-storage-browser-final.log: ecc7d083e0a8dc70a16a1190c5d1ed271c1091f5ba90ce6c7cc4cf4281cbbc22
- g4-storage-contract.log: 883aa12bdc4e4d8903e9a644d2b558e73a81bf13bc7f2b792c603dc72c9bb6fa
- g4-storage-node.log: 56afc7abd284d7e1a37ae5723ab0b5e4ec2b299cce8b73950afbc24c6aa7e866

源码 SHA-256：
- web/src/main.ts: d6d7fc327bbd88a9fae55d4eee1b1fe62541e43d7d2f59a00df137405bfcc7eb
- web/tests/browser/storage-recovery.spec.mjs: d1685a8bed2341d0e97f00130025adea97a8b7d5f8b34599aa75ee917f2c7d2c

## 限制

这是单页面串行写入和注入故障恢复证据，不证明跨标签页并发写入的线性一致性、两种浏览器存储之间的原子事务或断电耐久性。旧 fallback 的真实新旧次序不能反推。异常重置可能部分删除持久副本，因此明确标记不完整并保留内存草稿。Guest 强制停止仍为 unconfirmed；未进行实际 HTTPS、Pages 或 Keystone 发布验收。G4 PARTIAL；不开始 G5/G6，不部署。
