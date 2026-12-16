# ForgeLab 纳入说明：LibreDesk Go 规则引擎可靠性研究

纳入日期：2026-12-16（UTC+8）。

状态：**独立研究原型与历史证据；正式 Unkernel Guest 实验准入 BLOCKED**。本目录不属于已注册产品实验，不进入浏览器 Registry、Module Bundle 或静态发布制品。当前 G6 未完成 CORE_FROZEN；不改变活动路线或执行契约。

## 原始材料

本目录原始 21 个文件逐字节对应交付的 LibreDesk-Go-规则引擎可靠性实验包.zip。原始 SHA256SUMS.txt 覆盖其余 20 个原始文件。本说明是唯一新增的归档说明，不改写原始报告中“未向远程仓库写入”的历史交付描述。原始研究固定 LibreDesk commit [554b77bd6125e83a8262c7ad49a5ab506b0b7b3a](https://github.com/abhinavxd/libredesk/tree/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a)。

- [实验说明与复跑](README.md)
- [完整研究报告](LibreDesk-Go-规则引擎可靠性研究.md)
- [PostgreSQL 迁移设计草案](DESIGN-postgresql.sql)：未执行，不是生产迁移。
- [运行退出回执](exit-status.txt) 与 [验证日志](results.txt)：历史 Go 1.27.3 / Linux amd64 / CGO / 系统 SQLite 3.46.1 的参考执行；标准测试 14/14，预期 Race Detector 负对照退出 1，其余 13 项重复 5 轮 PASS。内置 SQLite 的历史整套 race 运行因故意的负对照失败，不标记为完整通过。上游 Go 1.27.5 的真实 Engine 对照及原始测试另见历史日志。
- 原始研究代码、测试、固定 go.mod/go.sum 和 upstream 测试注入脚本一并保留。上游生产源码与 SQLite 驱动未复制进入本仓库；再执行时需从各自固定来源获取并保留相应许可。

归档完整性校验（在本目录执行）：

```sh
sha256sum -c SHA256SUMS.txt
bash -n run.sh run-verified.sh upstream/run-upstream.sh
```

宿主机独立对照复跑（不属于产品执行，不修改历史输出；ForgeLab 平台冻结 Go 1.27.4，保留原始独立模块 go 1.23 语言级别）：

```sh
GOTOOLCHAIN=go1.27.4 CGO_ENABLED=1 GOFLAGS=-tags=libsqlite3 bash ./run-verified.sh
```

需有相应 Go 工具链、C 编译器、系统 SQLite 3.46.1 开发头文件和库，以及精确依赖下载或已有缓存；实际版本与输出必须另行记录，不能把历史日志视作此命令的新执行结果。本次归档已校验原包与解包文件的字节一致性、摘要及 shell 语法，未取得新的冻结工具链复跑结果。

## 后续正式准入路线

1. 在 G6 退出后按开发计划评审候选，先将队列饱和、取消与背压、状态版本 CAS、幂等与失败重试拆成独立行为契约，确定学习目标与可验证检查。
2. 在不扩展平台核心的前提下，采用冻结 Go 1.27.4 及真实 Guest 支持的源码和依赖；先单独验证纯 Go 模型。不得以模拟持久化替代原 SQLite 真实事务的历史结论。
3. CGO SQLite、race instrumentation、子进程故障注入和真实 PostgreSQL 的可用性或等价性尚未验证；如缺能力，保持 BLOCKED，不新增宿主执行后端或运行时 fallback，不声称正式 Guest 验收。
4. 正式候选须分别完成不可变来源、依赖及许可记录、统一 Builder、真实 Unkernel Guest、资源预算、结果校验与全量 CI，以及独立 PR 审查。详见 [实验准入](../../experiments/README.md) 和 [唯一开发计划](../../DEVELOPMENT_PLAN.md)。

本归档不修改 LibreDesk/PAP、ForgeLab Runner、产品声明、依赖锁、CI 或生产配置，也不授权部署。
