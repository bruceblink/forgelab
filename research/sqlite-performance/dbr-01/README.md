# DBR-01：单写入者有界队列与自适应批处理

状态：**独立研究原型已实现；真实 Unkernel Guest smoke 已通过；正式性能实验未验收。**

依据 [SQLite 研究设计](../DESIGN.md) 与 [PR #33 准入验证](https://github.com/bruceblink/forgelab/pull/33)。基线主线提交 `792249ddea0afb507428d7c8935586c341359787`。不重复 PR #32 的 81 次宿主机性能试验。保留 Unkernel-only、Local-first、Go 1.27.4、linux/arm64、GOARM64=v8.0、CGO_ENABLED=0、单 vCPU；不修改 Runner、Registry、生产配置、go-sqldb 或历史证据。

## 1. 业务与调度契约

每个请求具有唯一整数 ID，向同一个 SQLite 数据库插入确定性 payload。单请求成功的语义为恰好插入一行。批次内请求彼此独立，但共享一个原子事务；任何非 BUSY 错误或不明确的 COMMIT 都阻止该次试验通过。不能在 COMMIT 错误后自动重试，不能把部分提交标记为成功。

三组使用相同的开放环到达计划和固定 SQLite 配置：

- Direct：4 个独立物理写连接，单请求单事务。
- Fixed：1 个写连接，每批最多 4 个请求，收集窗口 2 ms。
- Adaptive：1 个写连接，首个请求出队后按 `min(8, 1 + len(queue))` 决定目标批大小，收集窗口 2 ms；空积压直接提交单请求。本轮为简单队列深度控制器，不声称具有反馈稳定性或最优性。
- 所有组共享容量 8 的非阻塞等待队列，不为每个请求创建 goroutine，不阻塞生产者等待容量。满队列立即拒绝。队列峰值为生产者观测值，不是连续采样的真实最大值。
- 等待队列不包含已出队的批次。总在途容量上界分别为 12、12、16；这会影响拒绝率，不能将其差异只归因于批处理算法。正式性能比较必须另设统一全局在途预算。
- 固定请求截止时间为计划到达时刻加 20 ms。派发前已过期则取消；排队期间采用惰性取消，在事务认领时剔除过期项。已经认领的请求不因客户端截止时间到达而取消数据库事务；提交后记录准时或迟到提交。该契约没有主动取消回调或提前释放排队容量的承诺。
- `BEGIN IMMEDIATE` 返回 SQLite primary code 5 时最多重试 4 次（总尝试至多 5 次）；固定重试间隔 250 微秒。忙耗尽单独记录，不当作过期或拒绝。其他错误、回滚失败、结果不一致、整体超时均使诊断失败。
- 同一数据库、4 KiB 页、WAL、`synchronous=FULL`、`busy_timeout=0`、`wal_autocheckpoint=1000`、`locking_mode=NORMAL`、`mmap_size=0`、每连接 `cache_size=-2048`、内存临时表。每个物理连接检查 PRAGMA 实际值；每次新建数据库，先清空初始化 WAL。没有预热阶段。
- 固定 Go/SQLite 版本及 source ID；关闭连接后重开，逐行验证 payload 与所有已提交 ID 完全一致，拒绝/取消/忙耗尽 ID 不得出现；执行 `integrity_check`。FULL 同步调用与 Guest 生命周期内数据一致性不等于物理介质持久性。

## 2. Smoke 计划及证据

固定 PCG 种子 `20261206` 和流标识 `0x4442523031`，对三种策略 × 两种负载进行可复现的配置洗牌。每个配置只执行一次 36 请求，共 216 个请求；`paced` 每 2 ms 派发一个，`burst` 每 12 ms 同时计划到达 12 个请求、共三次。实际派发依据单调时钟的绝对计划，不等待前一个事务完成。记录派发迟滞，而不是将迟滞从请求总耗时中扣除。

每个请求记录计划、派发、认领及终态时间、终态和事务关联；每个事务记录成员、开始、COMMIT 调用开始、结束、BUSY 次数及状态。验证器重新检查计划顺序、检查集合、请求身份、每个终态、事务成员唯一性、时间顺序、容量、批大小和实际已提交行数。重算排队到认领、认领到完成、端到端、COMMIT 调用耗时、提交行数、事务次数、忙错误、拒绝和取消分类。COMMIT 时间不等于整个事务时间；提交行吞吐分母为首个计划时刻到最后一个终态的总时间，不含数据库初始化或事后恢复检查。

`TestDBR01Admission` 检查队列满拒绝和过期边界；`TestDBR01Policy` 检查批量控制及收集停止；`TestDBR01Atomicity` 检查重复主键导致批次回滚、写锁忙耗尽及解除锁后成功提交；`TestDBR01Smoke` 检查 6 个配置的完整性。没有性能门槛断言。

真实运行环境：Go 1.27.4，SQLite 3.54.1，modernc.org/sqlite v1.61.1，固定 Unkernel v0.3.0-261129-61519ce，Chromium 159.0.8154.6。使用 PR #33 的共享开发者诊断浏览器代码；宿主机预编译 ARM64 测试程序仅用于验证原型行为。原始 Guest 日志、外部运行报告、验证器重算、构建依赖与源码摘要、宿主机开发对照见 `evidence/2026-12-06-smoke/`。

原型不注册到用户 Runner，不改变其预算或验证逻辑。单次小样本 smoke 的 P99 通常等于最大值，不能用于判断优势、尾延迟 SLA 或统计显著性。宿主机对照不是 ForgeLab 用户实验。Guest 诊断不证明实际 Guest 内 Go module 编译/链接、跨 Guest 恢复、断电持久性或 DBR-01 正式性能准入。

## 3. 复跑

可信构建环境安装 Go 1.27.4、Python 3、Playwright 1.65.2 及匹配 Chromium。构建阶段允许校验固定 module 依赖；Guest 不下载依赖。输出目录必须不存在。

```bash
cd research/sqlite-performance/dbr-01
./prepare.sh "$PWD/prepared/build-001"
(cd prepared/build-001 && sha256sum -c SHA256SUMS)
./diagnose.sh "$PWD/prepared/build-001" "$PWD/prepared/guest-001"
(cd prepared/guest-001 && sha256sum -c SHA256SUMS)
python3 verify.py --guest prepared/guest-001
```

如 Playwright 位于独立虚拟环境，使用 `PYTHON=/path/to/venv/bin/python`。宿主机开发对照：

```bash
mkdir -p prepared
GOTOOLCHAIN=local GOWORK=off GOENV=off GOFLAGS='' CGO_ENABLED=0 GOMAXPROCS=1 GOPROXY=off \
  go test -mod=readonly -v -count=1 -timeout=60s . > prepared/host.log
python3 verify.py --host-log prepared/host.log
```

复核已归档证据（不执行新试验）：

```bash
e=evidence/2026-12-06-smoke
(cd "$e" && sha256sum -c SHA256SUMS)
sha256sum -c "$e/source.sha256"
python3 verify.py --guest "$e" | cmp - "$e/verified.json"
python3 verify.py --host-log "$e/host-probe.log" | cmp - "$e/host-verified.json"
python3 -m unittest -v test_verify.py
```

## 4. 正式实验设计（提案，尚未执行）

先完成统一 Runner Contract v2 的完整依赖闭包、实际 Guest 编译和链接、注册、资源预算及外部证据验证。正式性能实验需明确存储后端和恢复边界，不将 tmpfs 结果解释为物理磁盘 FULL 持久性。

- 三个主策略沿用同一请求语义、同步等级、checkpoint 策略和重试预算；另加 single-direct（1 个写连接、批大小 1）用于隔离单写入者与批处理效应。
- 先开展独立校准，冻结绝对到达率，再生成正式计划。候选速率取预先定义参考能力的 0.25、0.5、0.8、1.0、1.2 倍；参考能力取 single-direct 独立校准结果，不随被测组改变。以平稳开放环与固定 burst 两种负载交叉。
- 正式对照采用相同等待/全局在途预算和截止时间。将容量、最大批大小、收集窗口、忙重试参数固定或单独分层，不同时改变多个参数来比较单一因素。
- 每个配置预定 20 个有效重复，固定基础种子与每轮派生种子，按配对随机顺序执行。先冻结预热、测量、冷却及失败规则，分离校准与正式样本，不从中途观察的性能结果选阈值。正式实现应支持分片、断点续跑、唯一 trial ID、原始证据摘要、失败分类和完整矩阵校验。
- 尾延迟按试验内 nearest-rank 计算，P99 发布前每个有效试验至少需要 10,000 个对应事件（目标 100 个尾部样本），并披露有效样本量和重复间不确定性。不同负载和拒绝率不可混为同一总体；全请求端到端分布、成功请求分布、迟到提交、取消、拒绝和忙耗尽分别报告。按试验为单位做配对置信区间，不把同批请求视为相互独立样本。
- 在 Runner 固定 64 KiB 输出与执行预算内，正式原始记录的分片/传输及校验需要统一契约支持；不能丢弃超限记录或改用外部用户执行后端。当前 6-case smoke 不满足正式样本预算，不能扩大结论。

下一阶段：在原型的语义和证据格式基础上实现统一全局在途预算及可复现正式计划；待 Runner v2 支持后验收。同时推进 DBR-02 的独立 Checkpoint 调度原型，复用 PR #33 的读快照与 WAL 能力证据。
