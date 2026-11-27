# 项目骨架

日期：2026-11-27

本次提交建立 ForgeLab 的最小可运行边界：

- api/：Go 1.22 API，提供 /healthz、课程目录和排队运行接口。
- web/：Vite + TypeScript 静态实验目录首页。
- experiments/：实验内容契约和首个实验目录约定。
- .github/workflows/ci.yml：API 单元测试与 Web 构建检查。
- Makefile：本地启动和测试入口。

当前 API 使用内存响应，仅用于骨架验收，不代表生产架构。下一步先实现首个 errgroup 实验和真实 runner contract，再引入数据库、队列与身份认证。
