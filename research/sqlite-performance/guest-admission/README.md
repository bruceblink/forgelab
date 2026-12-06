# SQLite Unkernel Guest 准入验证 module

状态：**SOURCE IMPLEMENTED / LOCKED BUILD VERIFIED / REAL GUEST DIAGNOSTIC PASSED / FORMAL RUNNER V2 BLOCKED**。不是正式注册实验，不是 Runner Contract v2 实现，不是 DBR-01 或 DBR-02 性能验收。

## 1. 基线及范围

- ForgeLab main：`8fc8602e01b1b4df377efa250afa371881aa8e86`；PR #32 已合并：https://github.com/bruceblink/forgelab/pull/32 。
- 研究设计：https://github.com/bruceblink/forgelab/blob/8fc8602e01b1b4df377efa250afa371881aa8e86/research/sqlite-performance/DESIGN.md 。
- 唯一 Runner 规范：https://github.com/bruceblink/forgelab/blob/8fc8602e01b1b4df377efa250afa371881aa8e86/runner/contract/contract.md 。
- 只新增本目录。保留 Unkernel-only、Local-first、Go 1.27.4、linux/arm64、GOARM64=v8.0、CGO_ENABLED=0、单 vCPU。准入测试固定 GOMAXPROCS=1；不创建新的生产后端、Registry 条目、Manifest schema、CI、部署或 go-sqldb 修改。
- PR #32 的 81 次 Python 宿主机试验不复跑、不修改原始证据。这里是小规模固定语义探针，不是性能基准。没有随机 workload，数据和顺序固定，不需要随机种子。

## 2. 驱动选择及来源

`modernc.org/sqlite v1.61.1`，固定 `modernc.org/libc v1.79.0`。选择纯 Go SQLite，避免 cgo、动态链接及外部 SQLite 可执行文件；不假定 Unkernel 支持其全部 Linux 系统调用。上游文档：https://pkg.go.dev/modernc.org/sqlite@v1.61.1 。Linux ARM64 声明的 SQLite 版本为 3.54.1。实际 `sqlite_version()`、`sqlite_source_id()`、compile options 和依赖身份必须记录；历史 3.46.1 数据不能直接并组。不是最新版本声明，也不是正式依赖安全/许可证验收。

`upstream/driver.go.mod` 与 `upstream/driver.go.sum` 是从同一固定上游 tag 读取的原始内容：

- https://github.com/modernc-org/sqlite/blob/v1.61.1/go.mod ，Git blob `8570e77e9af13763051f97fc55e8f600b7c3ac8f`。
- https://github.com/modernc-org/sqlite/blob/v1.61.1/go.sum ，Git blob `d2d95f9d2b0d276f856c1912d944aff64f23639f`。

两者的本地 Git blob 摘要已核对。上游 go.sum 只作为真实的校验种子，不是本 module 的完整 go.sum（不含驱动自身的 module zip / go.mod 校验值）。首次交付时网络受限；本次已在 Go 1.27.4 开发环境以 Go checksum database 完成依赖解析、校验并提交实际 go.sum。`prepare.sh` 使用已锁定的 go.mod/go.sum，禁止静默更新，记录实际模块和包依赖图。正式制品必须复核来源、许可证、固定 module/source/archives 摘要与实际选择图，禁止未审查升级、replace、在线 Guest 下载或未经审查的依赖 fallback。保留生成锁文件，正式构建使用 `-mod=readonly` 和固定离线依赖闭包。

## 3. 固定探针

`checks.txt` 是本 module 的测试发现清单，不是 Runner Registry。

| 检查 | 判定条件 |
| --- | --- |
| TestGuestFilesystemSync | `fdatasync`、文件 fsync、rename、目录 fsync、重开逐字节相同；记录 statfs 类型与实际临时目录 |
| TestGuestPOSIXLock | 父进程 POSIX record lock 存续期间子进程获得 EAGAIN/EACCES；释放后独立子进程获取成功 |
| TestGuestSharedMapping | 两进程分别打开文件进行 MAP_SHARED 映射，双向读取对方写入 |
| TestSQLiteIdentity | 实际 Go 1.27.4/GOMAXPROCS=1、SQLite 3.54.1、source ID、compile options、可获得的 build info；正式身份仍由 Runner 外部绑定 |
| TestSQLiteWriterLock | 两个物理连接，BEGIN IMMEDIATE 写冲突返回 SQLite primary code 5（SQLITE_BUSY），不接受 SQLITE_LOCKED 代替；无脏读，释放后成功提交 |
| TestSQLiteCrossProcessWAL | 同一数据库不同进程可读取旧值，禁止并发 writer，WAL/SHM 存在，提交后独立进程读写成功，逐行校验 |
| TestSQLiteCheckpoint | auto-checkpoint=0、长读快照、四次固定提交；PASSIVE 未完成、TRUNCATE busy、快照未变化；释放后 TRUNCATE 三值归零及 WAL 长度归零 |
| TestSQLiteRollbackReopen | 成功事务两行；失败事务含更新、插入和重复主键约束错误；ROLLBACK 后关闭、重开、逐行及 integrity_check |
| TestSQLiteAbruptExitRecovery | 子进程 FULL 提交两行后启动第二事务并迫使未提交帧写入 WAL，非零 os.Exit(73)，无显式关闭/rollback；父进程在重开前核对 WAL/SHM 及 WAL 尾帧结构，验证已提交/未提交行、integrity_check、TRUNCATE 后第二次重开 |

所有 SQLite 物理连接读取并检查 FULL、busy_timeout=0、auto-checkpoint=0、locking_mode=NORMAL。固定 4 KiB 页、关闭数据库 mmap 优化（不关闭 WAL 所需 SHM）、内存临时表。探针目录由 Go testing 创建，使用 Guest 可写临时文件系统，不使用宿主共享挂载；子进程仅由固定测试通过 os.Executable 重启同一测试二进制。子进程 10 秒外部 deadline、8 秒内部 timeout、8192 字节输出限制；SQLite 操作使用 20 秒 context，整个 Guest 仍须受 Runner ≤120 秒、64 KiB 输出、768 MiB 等固定预算控制。无自动重试、无测试 skip、无降级。测试用例的失败、超时、资源超限或子进程不支持均阻塞相关能力。

WAL 尾帧检查只检查 header/页大小/帧边界/提交标记，未验证 WAL checksum，不是 DBR-06 截断、损坏或故障注入。`os.Exit(73)` 不执行 SQLite 用户态关闭，但不是 SIGKILL、VM 崩溃、断电或跨 VM 重启。`fsync`/`fdatasync` 成功及 FULL 配置读回不证明底层介质稳定持久化。Guest `/tmp` 如为 tmpfs/initramfs，证据只覆盖同一 Guest 生命周期，禁止将其等同于持久卷。若需要断电语义，必须额外验证真实存储后端、VFS xSync、flush 传递及受控 VM/设备故障，仍不得扩大 Runner 运行时权限。

## 4. 可信构建环境复跑

从包含本 module 的 ForgeLab 工作树执行。准备阶段需要独立可信 Linux 构建环境、安装准确的 Go 1.27.4、网络到 Go proxy/sumdb、git、bash、sha256sum、Python 3（证据验证）。不是在 Guest 下载依赖，也不要求 ForgeLab 使用 Ubuntu 后端。

```sh
cd research/sqlite-performance/guest-admission
GOTOOLCHAIN=local go version
./prepare.sh "$PWD/prepared/run-001"
(cd prepared/run-001 && sha256sum -c SHA256SUMS)
```

`prepare.sh` 校验并复制现行 `go.mod`、`go.sum`，生成依赖图、包闭包和 linux/arm64 诊断 test binary；不会推送或部署。首次锁文件已实测生成，`go mod verify`、ARM64 构建、`go vet` 已通过。正式制品仍须固定完整依赖源、工具链、archive、许可证并验收资源预算。

如需独立宿主机功能对照（不是正式实验），在具备相同工具链和完整依赖缓存的 Linux 环境运行：

```sh
unset GOOS GOARCH GOARM64 FL_SQLITE_ADMISSION_CHILD FL_SQLITE_ADMISSION_PATH MODERNC_SQLITE_OFD_LOCK
set +e
GOTOOLCHAIN=local GOWORK=off GOPROXY=off CGO_ENABLED=0 GOMAXPROCS=1 \
  go test -mod=readonly -v -count=1 -timeout=100s . > prepared/run-001/host-probe.log 2>&1
rc=$?
set -e
python3 verify-log.py prepared/run-001/host-probe.log --exit-code "$rc"
```

宿主机日志只保留为诊断证据，不作为 Guest 准入，不是新增用户执行后端。

## 5. Unkernel Developer 诊断与正式验收

现有 `web/src/runtime/compiler.mjs` 仍绑定 errgroup package、importcfg、testmain 和 Go 1.22 语言级别；`web/src/runtime/guest.mjs` 绑定固定 CHECKS、旧 manifest、只读挂载和固定二进制/旧编辑分支。当前统一 Runner Contract v2 是 DESIGN BASELINE，不是已完成的运行时。不能通过现有编辑入口上传 modernc 完整 module，不能伪造 Registry 或修改 Runner 以获得测试通过。

可信开发者诊断脚本 `diagnose.sh` 使用固定 Unkernel v0.3.0-261129-61519ce、固定发行包和 kernel SHA-256、隔离的 loopback HTTP 服务及真实 Chromium Worker。仅以只读挂载输入锁定的 ARM64 诊断二进制，复制到 Guest /tmp，校验实际文件摘要；执行九项固定检查并保留实际退出码、输出和停止状态。它不注册到用户 Runner，不打包到静态站点，不部署。

复跑需要已安装 Python Playwright（实测 1.65.2）和匹配 Chromium：

```sh
python3 -m playwright install chromium
./diagnose.sh "$PWD/prepared/run-001" "$PWD/prepared/guest-001"
(cd prepared/guest-001 && sha256sum -c SHA256SUMS)
```

如果 Playwright 位于独立虚拟环境，使用 `PYTHON=/path/to/venv/bin/python`。诊断输出目录必须不存在；所有下载、浏览器制品和诊断二进制留在本地 prepared/ 下。不得把此脚本接入生产 API 或用户编辑器。

该脚本仅检查日志、固定检查集合及自报版本，不会输出 `guest_accepted=true`。预编译测试二进制只能支持开发者能力诊断；**不能替代正式完整 module 的 Guest 内编译和链接**。正式验收由统一 Runner v2 完成：经过审查的固定 module/provenance、完整依赖 archive 图、Manifest/制品/源码摘要、Guest 内 Go 1.27.4 编译和链接、9/9 注册检查均 PASS、未截断、exit=0、可信 Host 验证与 Guest/Worker 清理均满足现行契约。未经证据不得登记为 validated/accepted。本目录不创建平行 Manifest 或 Runner。

## 6. DBR-01 / DBR-02 准入映射

- DBR-01：身份、文件同步、POSIX 锁、连接/跨进程写互斥、事务回滚与退出恢复通过后，才允许设计单写入者有界队列、自适应批处理、开放环业务到达率及固定 FULL 语义的正式对照。必须固定完整正确性语义，记录队列等待、提交、端到端延迟、背压、取消和拒绝；不得把忙等待消失等同于吞吐提升。
- DBR-02：额外要求真实 SHM 共享、WAL 文件、长读快照、PASSIVE 剩余帧、TRUNCATE 释放后回收通过。必须区分默认/固定阈值/后台策略，记录 Checkpoint 进度、WAL 峰值、提交 P99、读快照生命周期。FULL 只标记已验证的调用/进程恢复级别，真实介质持久性需独立证据。
- 两项已获得真实 Guest 生命周期内的功能诊断证据，可推进研究设计；正式注册、性能试验准入及跨 Guest 持久性仍未完成，不引入宿主机执行替代路径。

## 7. 2026-12-06 实际验收状态

- 初次交付环境 Go 1.23.2、OverlayFS，未完成驱动构建。后续可信隔离开发环境从 Go 1.27.3 升级至 1.27.4，官方发行包 SHA-256 校验通过。
- 实际依赖锁文件、模块校验摘要、依赖图、构建信息与源码摘要见 `evidence/2026-12-06-guest-diagnostic/`。宿主机功能探针 9/9 PASS（开发对照，非性能基准）。
- 真实 Unkernel v0.3.0-261129-61519ce，Chromium 159.0.8154.6，Go 1.27.4 linux/arm64，CGO_ENABLED=0，GOMAXPROCS=1，SQLite 3.54.1，Guest /tmp 为 tmpfs（statfs 0x1021994）。九项诊断探针 9/9 PASS，退出码 0，未截断，Guest 正常停止，内核和输入二进制摘要一致。
- 长快照期间 PASSIVE 返回 (0,4,0)，TRUNCATE 返回 (1,4,0)；释放快照后 TRUNCATE 返回 (0,0,0)。非正常退出恢复时 WAL 共 68 帧，最后提交帧为 1，未提交尾帧 67；恢复后逐行、integrity_check 和再次重开均通过。
- 原始 stdout/stderr 与宿主机日志、报告及校验结果见证据目录。实际 Guest 内编译/链接、Runner v2 注册、正式依赖 provenance/许可证及资源预算门禁尚未完成；跨 Guest 重启及物理断电持久性没有验证。

从本目录复核历史证据（不重新执行 81 次宿主机基准）：

```sh
e=evidence/2026-12-06-guest-diagnostic
(cd "$e" && sha256sum -c SHA256SUMS)
sha256sum -c "$e/module-source.sha256"
python3 verify-log.py "$e/guest-probe.log" --exit-code 0 --guest-candidate
```

重复验证：第二次 prepare.sh 生成的 ARM64 二进制与第一次逐字节相同；第二次 diagnose.sh 同样通过 9/9，原始日志及报告保存在证据目录 repeat/。
