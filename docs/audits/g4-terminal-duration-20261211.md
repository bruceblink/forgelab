# G4 终态耗时采样与清理等待证据（2026-12-11）

状态：LOCAL PASS / CI AND REVIEW PENDING。精确基线 main `1d04cb0ec5ee02f5191874bdafd364dc3dabcc93`、Git Tree `7b00b8cc7d90268016ac716c2e870ee64e0f9e0f`。PR #51 已验收合并，主线 CI 48770477349 和 Browser Runtime 48770477430 均成功。G4 唯一任务仍为 Issue #46。

## 实际缺陷与复现

Runner Contract 第 6 节规定 duration_ms 为从 running 到终态的宿主单调时钟观测毫秒。原 Supervisor 在终态决定时采样，随后才执行 Worker terminate、等待实际 Host 原生解码器关闭及结果校验，因此漏计清理等待。另将 queued 同步回调时间计入 running deadline。

复用既有原生 gzip 解码器测试屏障及可注入的单调时钟，修复前两项测试 exit 1，实际断言分别为 0 != 250、60000 != 60250。上述数值是确定性测试时钟，不是浏览器实测性能数字。

## 修复与本地验收

- running 发出前开始单调计时和 deadline；终态实际交付前统一重新采样 duration_ms 并验证事件结构。成功、失败和保守错误结果共用同一发布函数。
- 不改变已锁定终态、取消/deadline 优先级、清理失败覆盖规则、单活动 admission 或执行时限。已锁定终态的清理时间可使最终耗时超过请求 timeout；不把清理等待视作新的执行时限。
- Web 45/45，G1 341/341，冻结环境检查及静态构建通过。新增回归覆盖 queued 时间排除、正常及失败的 Worker terminate 耗时，以及取消/deadline 等待 native decoder 关闭的耗时。
- 实际 Chromium 产品浏览器的解码取消专项 1/1 通过。增加真实 250 ms 测试屏障等待，使用同一页面 performance.now() 观察 running 后的耗时下界；结果不早于屏障释放，读写锁各释放一次，无新压缩输入及危险 readable.cancel 调用，随后真实参考解答成功。不是伪造运行结果。
- 静态 inventory 40 文件、47,237,953 字节；原实验 Manifest、artifact、Go/Unkernel、Python、资源预算与 schema 不变。

原始日志及确切源文件摘要：

- `duration-before.log`：`9eb2fa696cd86af91fb07aa68f7c52967b68e276e9275e08eb6cf949a850d3b5`
- `duration-web.log`：`a2544054d3fb85f1ab92a1cbda84184cb197e37dbdc76691736735a72cb3a10a`
- `duration-g1.log`：`a1551671400e7f4b8c4203a22823bef7f2bb1be5ec9c17b1a956a7a8d911afd0`
- `duration-browser.log`：`156000b36be07b57c9dc30bdcaa40e6d98411a2a45a51f8f5ac0b2a6eab5a522`
- `duration-build.log`：`a339f0421c8f1a32d9b87a24e8eeb13e0aa477b8fcc3d9ea07afef0f06eb64b9`
- `duration-inventory.json`：`288f28463303f4b9fccd49938f84286b6b20e100cd29bc534d4030d627d57f0c`

- `web/src/runtime/supervisor.mjs`：`1fa6c378c28660aac5ac170846def14022d66345385c1f96136638254acfbd49`
- `web/tests/g4-supervisor.test.mjs`：`15cbfda6f99768abea9810786ab6dbb64855d751fa5b05e09b16cc9e8abaefc9`
- `web/tests/browser/product-v2.spec.mjs`：`f19e7dc4798499044ef7949176ae73ab41c971329c1bbf253cccc3258a881f86`

## 交付边界

仅修改上述三个源码/测试文件及进度、审计文档。待当前提交完整 CI、独立代码审查、Rebase 合并与实际主线复验。G4 不因本地通过自动验收，G5/G6 未启动。未声称物理 OS 资源回收、实际 HTTPS/Pages/Keystone 验收、发布或部署。
