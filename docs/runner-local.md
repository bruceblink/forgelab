# 历史 Native Runner

可信本地 Go Runner 已被浏览器 Unkernel 后端替代，不再参与构建、部署或运行时选择。历史实现见 [迁移前主线 caa170f](https://github.com/bruceblink/forgelab/tree/caa170f625e11fb21340f83e4c10cf7726df7b29)。

原生 `go test -mod=vendor -race -count=100 ./solution` 仍作为开发期行为对照；它不是用户执行后端。浏览器执行和安全边界以 [Runner Contract v1](../runner/contract/v1/contract.md) 和 [开发计划](../DEVELOPMENT_PLAN.md) 为准。
