# G4：fallback-only 工作区重置验证（2026-12-11）

## 基线与缺陷

- 已验收 main：`47f1741f31d8f712b41f177896306fae06da9739`，Tree `a45c2d244391b10842749166bca64f051875772c`。[PR #50 最终验收](https://github.com/bruceblink/forgelab/pull/50#issuecomment-7616306126)。
- [PR #49 实质审查意见](https://github.com/bruceblink/forgelab/pull/49#discussion_r4884679029)：IndexedDB 无法打开时，重置跳过当前工作区的两个 fallback 键。
- 先新增实际 Chromium 产品回归，在旧构建上复现：预期 fallback 重置，实际报告 Workspace reset incomplete，测试退出 1。

## 实现与边界

等待既有写队列；首先确认两个 fallback 键可读。主库能打开时，必须等待删除事务成功后才清除 fallback；主库不能打开时，独立清除两个可访问的 fallback 键并读回验证。仅完成可访问存储的重置时明确提示 primary reset not confirmed，不声称不可访问的 IndexedDB 已删除。恢复访问后旧主记录仍可能存在。保留历史数据和无关键；失败时保留当前内存草稿并提示导出。跨存储操作不是原子事务，不提供跨标签并发一致性保证。不改变存储 schema、运行时、环境锁、预算、依赖或 CI。

## 实测

- 固定 Node 24.22.3、pnpm 12.24.0；实际产品静态构建、TypeScript 检查及静态制品校验成功。
- 实际 Chromium 存储专项 11/11（原 7 项与新增 4 项）：无法打开主库时清除两个 fallback 键并验证重载；fallback 读取失败保留主库；fallback 删除失败保留内存草稿并可重试；已有主库暂时不可访问时准确报告未确认，并在恢复访问后完成重置。
- Web 43/43、G1 341/341，无跳过。
- 以上为本地已验证范围，尚未宣称当前候选完整 PR CI 或主线验收；完整真实 Guest、全量产品浏览器、负向生命周期、HTTP 离线、五项 CI、独立审查、Rebase 和合并后复验仍为门禁。

原始私有 Sprite 日志 SHA-256：

- g4-fallback-reset-before.log：`b1c847ef1c3a2825eb9277cd3952d2c311cff3260378a375a0ca77574fc0325d`
- g4-fallback-reset-after.log：`1506c0a40f0c1c4d83d45051da521c49bcf5858e6f1d685ab1dd7850abdcf477`
- g4-fallback-reset-web.log：`7716c585d1bf9aa19a205e1ed9aded193e878b4089f15ae89602659aaabe2028`
- g4-fallback-reset-contract.log：`1689d4e04158f5031c4d80d4206427c4694ab3b1aff29fff1a6fb0fedd1a3bd5`

受测源码 SHA-256：

- web/src/main.ts：`34ac9cde25dd54e7067856710e118b440a0565aed261d03568edf896503e45be`
- web/tests/browser/storage-recovery.spec.mjs：`c936e826f38dc9522f7a37264a345ec6b913beb52d9a411cd1e1eca982d23eba`

G4 保持 PARTIAL；本增量待完整 CI 与主线复验通过后再关闭对应缺陷，随后按 Issue #46 核查剩余退出条件。G5/G6 未启动；无发布或部署。
