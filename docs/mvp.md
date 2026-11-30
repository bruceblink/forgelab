# Browser-native MVP

状态快照：2026-11-30。当前主线 a1d1d08，后续 F3.4–F3.6 在草稿 PR #12。

- [x] 单 Worker 中真实启动 Unkernel，执行固定 errgroup v1 并通过五项检查（PR #2）。
- [x] 真实负向 fixture、缺失资源、基本取消与重置（PR #2）。
- [x] 实际运行中的超时/取消、资源损坏、Worker 重建（PR #4）；宿主 OS RSS 回收实测仍待补充。
- [x] 静态生产部署、在线浏览器隔离和真实 Guest 验收；离线 Pages 预览端到端验收仍未通过。
- [x] Go starter 修改→Guest 编译→测试的完整闭环（P2）。
- [x] IndexedDB 本地持久化、导入导出与错误处理（P3）。
- [x] F3.1–F3.3 离线资源、原子版本更新及隔离可靠性验收，已合并。
- [ ] F3.4–F3.6：受保护预览、源码分发审核及候选包机制；代码与隔离测试已完成部分工作，真实预览、完整对应源码和持久分发仍待通过。
- [ ] Keystone 生产真实权限验收与付费权益。
- [ ] 增加 Zig/Rust、Linux IPC 和并发实验。

不部署 API、远程 Runner、数据库或商业化执行服务。旧服务端执行器已移出工作树，原生 Go 测试只作为开发期参考。P2 不是通用 Go 编译环境。执行进度、证据与后续研究见 [DEVELOPMENT_PLAN.md](../DEVELOPMENT_PLAN.md)。生产离线模式尚未启用。
