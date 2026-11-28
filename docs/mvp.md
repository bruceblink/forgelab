# Browser-native MVP

- [ ] 单 Worker 中真实启动 Unkernel，执行固定 errgroup v1 并通过五项检查
- [ ] 真实负向测试、资源损坏、取消、超时和重置
- [ ] 静态预览部署、浏览器兼容性和文件大小验收
- [ ] Go starter 修改→Guest 编译→测试的完整闭环
- [ ] IndexedDB 保存结果、导入导出、离线资源
- [ ] 增加 Zig/Rust、Linux IPC 和并发实验

不部署 API、远程 Runner、数据库或商业化服务。历史本地 Runner 仅在新后端验收后清理。执行进度、证据与后续研究见 DEVELOPMENT_PLAN.md。
