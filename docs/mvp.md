# Browser-native MVP

历史状态快照：2026-12-01。以下已完成项目属于旧实现。2026-12-03 的现行设计见 [统一 Runner Contract](../runner/contract/contract.md)，新版不得复用历史通过状态。已合并主线 8089652；当前生产部署仍为 a1d1d08。Unkernel 0.3.0 已合并但尚未部署；后续发布门槛仍按开发计划执行。

- [x] 单 Worker 中真实启动 Unkernel，执行固定 errgroup v1 并通过五项检查（PR #2）。
- [x] 真实负向 fixture、缺失资源、基本取消与重置（PR #2）。
- [x] 实际运行中的超时/取消、资源损坏、Worker 重建（PR #4）；宿主 OS RSS 回收实测仍待补充。
- [x] 静态生产部署、在线浏览器隔离和真实 Guest 验收；离线 Pages 预览端到端验收仍未通过。
- [x] 历史 Go starter 单文件修改→Guest 编译→测试闭环。
- [ ] P2 统一完整 Module Runner：完整 schema/向量、errgroup 迁移、多包/内外测试变体、离线及故障验收。
- [ ] DBL-0 证据闭包及 DBL-1 Stage 01/05 真实完整 Module Guest 验收。
- [x] IndexedDB 本地持久化、导入导出与错误处理（P3）。
- [x] F3.1–F3.3 离线资源、原子版本更新及隔离可靠性验收，已合并。
- [ ] F3.4–F3.7：受保护预览、源码分发审核、候选包机制与发布预检；代码与隔离测试已完成部分工作，真实预览、完整对应源码和持久分发仍待通过。
- [ ] Keystone 生产真实权限验收与付费权益。
- [ ] 增加 Zig/Rust、Linux IPC 和并发实验。

不部署 API、远程 Runner、数据库或商业化执行服务。旧服务端执行器已移出工作树，原生 Go 测试只作为开发期参考。新 P2 支持固定完整 Go module，不是任意 Module 下载或执行环境；取消历史固定二进制和单文件兼容路径。执行进度、证据与后续研究见 [DEVELOPMENT_PLAN.md](../DEVELOPMENT_PLAN.md)。生产离线模式尚未启用。
