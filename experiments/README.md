# Experiments

实验定义行为契约、starter、solution 与可执行验收测试。ForgeLab 用户侧仅由浏览器中的 Unkernel 执行实验，不使用本地 Docker 或远程 Runner。

历史 `go-errgroup-cancellation/v1` 已通过 Chromium 正负向验收，仅作为旧实现记录。现行目标为 [统一 Runner Contract](../runner/contract/contract.md)：每个实验提供固定完整 module、Manifest、编译图、注册检查与可编辑文件范围；固定/编辑共用一条 Guest 管线。errgroup 须迁移并重新验收，DBL Stage 01/05 尚未注册。开发期原生 Go test/race 只是对照，不是用户后端。
