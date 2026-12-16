# LibreDesk Go 规则引擎可靠性实验

研究基线：LibreDesk 提交 554b77bd6125e83a8262c7ad49a5ab506b0b7b3a。日期：2026-12-16（UTC+8）。
本目录是独立实验，不是 LibreDesk、ForgeLab、PAP 的代码补丁。未向任何远程 Git 仓库写入。

## 快速复跑

要求：Go 1.23 或更新版本，开启 CGO，Linux/macOS 的 C 编译器，首次下载 Go 模块需要网络。实际上游测试要求提交所声明的 Go 1.27.5；独立实验使用 go-sqlite3 v1.14.32。SQLite 使用驱动自带的 SQLite，不依赖 sqlite3 命令。

```bash
chmod +x run-verified.sh upstream/run-upstream.sh
./run-verified.sh
```

本次完整验证使用系统 SQLite 3.46.1（需要 sqlite3 开发头文件及链接库，例如 Ubuntu 的 libsqlite3-dev）：

```bash
GOFLAGS=-tags=libsqlite3 ./run-verified.sh
```

默认不指定 GOFLAGS 时编译驱动内置 SQLite，第一次 CGO 编译可能耗时。原始 run.sh 是保留的首次测试命令，它包含预期失败的 Race Detector 负对照；不要把它的非零退出当成所有测试都失败。run-verified.sh 独立运行负对照，确认出现预期 race 报告后再执行其余正向 race 测试。

单独重跑：

```bash
go test -v -count=1 -run 'TestQueueSaturation|TestTimerCancelAndClose|TestCancelThenAccept|TestCloseReentrantDeadlock|TestConcurrentSnapshotsAndSuppression|TestSameAggregateOutOfOrder|TestActionPartialFailure' .
go test -v -count=1 -run 'TestDurable|TestOutbox|TestStandaloneQueue|TestConcurrentCAS|TestCrashBetweenEffect|TestRetryAndDeadLetter' .
go test -race -count=1 -run '^TestTimerCancelAndClose$' . # 负对照：预期非零
go test -race -count=5 -skip '^TestTimerCancelAndClose$' -timeout=120s ./...
```

原代码对照（使用一次性工作目录，不对远程进行写操作）：

```bash
git clone --no-checkout https://github.com/abhinavxd/libredesk.git /tmp/libredesk-research-checkout
git -C /tmp/libredesk-research-checkout checkout --detach 554b77bd6125e83a8262c7ad49a5ab506b0b7b3a
./upstream/run-upstream.sh /tmp/libredesk-research-checkout
```

测试脚本复制一个独立测试文件到 upstream checkout 的 internal/automation 目录，退出时删除该文件。它不改变生产源码。需要依赖下载成功。定时器测试用 testing/synctest 虚拟时间触发原版一小时 ticker。

## 文件

- baseline.go / baseline_test.go：最小行为模型，原代码风险机制的可控实验。
- outbox.go / outbox_test.go：SQLite 真实事务、单独持久队列、同事务 Outbox、版本 CAS、租约、fencing、重试、死信和动作幂等。
- upstream/reliability_research_test.go.txt：在固定提交中直接使用真实 Engine 的额外测试，非独立模块代码。
- upstream/run-upstream.sh：上游实验运行脚本。
- DESIGN-postgresql.sql：PostgreSQL 迁移设计草案（未执行，不可直接用于生产）。
- results.txt / upstream-results.txt / upstream-original-tests.txt：真实运行输出（以实际交付结果为准）。
- source-audit.txt：固定提交检出后的调用位置证据。

## 实验边界

测试不是生产容量测试。饱和实验禁止消费；12000 条 SQLite backlog 一次批量写入，不能与 Channel 逐条入队进行延迟/吞吐对比。SQLite 真实验证进程退出后的重开恢复，不包含断电、磁盘损坏或多节点故障。外部接收端用第二个 SQLite 文件模拟支持唯一幂等键的服务，并非 SMTP/WhatsApp/Webhook 集成测试。关闭锁环模型的 callback 是刻意注入的非抑制事件，未证明当前生产动作一定走到这一回调。标准测试和 Race Detector 通过只能证明已覆盖路径，不代表所有并发错误都不存在。

## 生产演进注意事项

业务版本和 Outbox 必须由同一个写事务产生；单独持久化后发布仍有双写窗口。租约令牌只限制受它保护的存储操作；外部网络调用需要目标协作的幂等键或状态查询。对于不可确认是否执行成功的 API，使用 unknown 状态和人工/自动对账，不承诺 exactly-once。
本实验的 action key 仅含事件 ID 与动作序号，生产必须加入规则 ID、不可变规则版本，并校验 payload 摘要。排序示例采用每个聚合的最早未完成事件：死信会阻止后续事件，需要显式处置。测试使用可控逻辑时钟，生产使用数据库时钟、租约续期和受限重试；当前代码在反复崩溃但从不显式 Fail 时不自动进入死信。SQLite 中每 Store 只保留一个连接，跨 Store 通过 IMMEDIATE 事务争用；不能把这种行为直接推广为 PostgreSQL 并发性能结论。
