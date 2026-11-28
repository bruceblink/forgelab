# Browser-native MVP

- [x] 单 Worker 中真实启动 Unkernel，执行固定 errgroup v1 并通过五项检查（PR #2）
- [x] 真实负向 fixture、缺失资源、基本取消与重置（PR #2）
- [ ] 实际运行中的超时/取消、资源损坏、Worker 重建及资源回收边界
- [ ] 静态预览部署、浏览器兼容性和文件大小验收
- [ ] Go starter 修改→Guest 编译→测试的完整闭环
- [ ] IndexedDB 保存结果、导入导出、离线资源
- [ ] 增加 Zig/Rust、Linux IPC 和并发实验

不部署 API、远程 Runner、数据库或商业化服务。旧服务端执行器已移出工作树，原生 Go 测试只作为开发期参考。执行进度、证据与后续研究见 DEVELOPMENT_PLAN.md。

P2 新增固定 Go 实验的编辑编译路径，必须由真实浏览器 starter 失败、修改后成功以及语法错误三项证明，不宣称通用 Go 编译环境。
