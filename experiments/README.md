# Experiments

实验定义行为契约、starter、solution 与可执行验收测试。ForgeLab 用户侧仅由浏览器中的 Unkernel 执行实验，不使用本地 Docker 或远程 Runner。

首个 `go-errgroup-cancellation/v1` 已通过 Chromium 正负向验收。开发期可运行原生 Go test/race 进行行为对照。用户修改代码后的 Guest 内编译属于 P2，未完成前不声称支持。
