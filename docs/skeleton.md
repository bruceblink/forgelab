# 项目结构

- `web/`：唯一的用户应用与浏览器 Runtime。
- `experiments/`：实验源码、行为契约、测试与 vendor 依赖。
- `runner/contract/contract.md`：唯一权威执行规范（统一 v2 设计）。`runner/contract/vectors/` 为固定验收输入；完整 schema/向量导入属于待完成 G1。
- `scripts/`：当前历史构建实现尚待统一 Module 制品、registry 和构建图生成器替换；保留静态 inventory、离线清单和浏览器许可证声明；草稿 PR #12 还包含独立源码候选校验与分块工具。
- `.github/workflows/`：开发期原生对照及真实 Chromium 验收。
- `docs/`：架构、开发、发布约束及 `docs/audits/` 中的版本化源码审计证据；源码归档与分块本身不进入 Git 或运行目录。

不部署 Go API、Native Runner、容器执行池、数据库或网络代理。
