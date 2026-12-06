# SQLite 性能研究实验（独立基准）

状态：**历史宿主机探索性基准，非 ForgeLab Guest 正式验收**。本目录仅为独立研究材料，遵守仓库 Unkernel-only、Local-first 和 Go 1.27.4 约束。Python 仅用于复用历史宿主机基准与证据分析；不注册到浏览器 Registry，不修改 Runner Contract，不作为替代执行后端，不进入静态发布产物。后续正式 Go Module 实验需独立 PR、真实 Unkernel Guest 验收和现行 CI 门禁。

## 范围与证据来源

- 原始问题：2026-12-04 关于 SQLite 是否还有优化空间的讨论。
- 原始文章：[关于SQLite和DuckDB怎么选](https://app.notion.com/p/2c25c571bb7d802aa777ec0c7c02c472?pvs=204)。已读取原文；不修改或发布文章。
- 本次为独立合成数据实验，非历史一万行数据的精确重放（未获得历史完整 SQL 与数据）。
- 实际执行：SQLite 3.46.1、Python 3.13.5、Linux x86-64 容器、4 核等效 CPU 配额、4 GiB 内存、OverlayFS。完整版本、source ID、编译选项、运行参数及代码 SHA-256 见 `evidence/2026-12-06-host/environment.json`。
- 27 个配置，每配置 3 次，共 81 次；所有状态为 ok，所有实验完成后的关闭连接、重新打开数据库、逐行比对及 integrity_check 通过。这不是断电或进程崩溃恢复测试。

## 文件与历史证据

- `bench.py`：原始完整 Python 基准，仅依赖标准库。
- `summarize.py`：原始证据校验与统计汇总工具。
- `REPORT.md`：原始研究报告、后续研究提案与官方资料。报告中的“未修改项目”指 2026-12-06 原始试验交付状态。
- `evidence/2026-12-06-host/`：原始 81 次试验的 `trials.jsonl`、`environment.json`、`completed.json`、`run.log`，逐文件与原实验包一致。
- `SHA256SUMS`：归档的原始源码、报告和历史证据摘要。
- `DESIGN.md`：后续复用路线与 Unkernel 正式实验准入条件。

原始 `summary.csv` 和 `summary.json` 是派生文件，不重复提交；使用原始分析器在新目录重建。本次本地验证已重建出与历史包完全相同的 SHA-256。保留期望摘要于历史证据目录的 `DERIVED-SHA256SUMS`。

```sh
cd research/sqlite-performance
sha256sum -c SHA256SUMS
mkdir -p results
# 新目标目录必须不存在；不要在历史证据目录生成派生文件。
test ! -e results/replay-2026-12-06 || exit 1
cp -r evidence/2026-12-06-host results/replay-2026-12-06
python3 summarize.py results/replay-2026-12-06
(cd results/replay-2026-12-06 && sha256sum -c ../../evidence/2026-12-06-host/DERIVED-SHA256SUMS)
```

## 复跑

进入 `research/sqlite-performance` 目录。以下为独立宿主机复跑命令，不是 ForgeLab Guest 执行命令。默认要求 SQLite 3.46.1。Python 版本不决定 SQLite 动态链接版本，先核对实际版本：

```sh
mkdir -p results
python3 -c 'import sqlite3; print(sqlite3.sqlite_version)'
python3 bench.py --out results/rerun-001 --work-dir /tmp --repeats 3
python3 summarize.py results/rerun-001
```

`--out` 必须是尚不存在的新目录，避免覆盖历史证据。`--work-dir` 是临时数据库的父目录，应使用有权限的本地文件系统路径；测试期间不要复制或打开临时数据库。

仅重跑 E01 和 E02：

```sh
python3 bench.py --out results/rerun-query --experiments E01 E02 --repeats 3
python3 summarize.py results/rerun-query
```

在本机物理磁盘开展较长的后续实验（将路径替换为实际 NVMe 上的可写目录；该命令未在本次执行）：

```sh
mkdir -p "$HOME/sqlite-lab-tmp" results
python3 bench.py --out results/extended-001 --work-dir "$HOME/sqlite-lab-tmp" \
  --repeats 15 --query-sizes 10000 100000 1000000 \
  --rows 100000 --queries 2000 --inserts 100000 \
  --updates 80000 --seconds 30 --checkpoint-writes 10000
python3 summarize.py results/extended-001
```

注意：100 万行 E01 无索引组可能较慢；当前查询测试会在内存保留结果供独立验证。其他 SQLite 版本仅用于版本对照时，使用 `--require-version any`，并区分证据组，不合并为同一版本的统计结果。

## 数据模型

```sql
CREATE TABLE events (
    id INTEGER PRIMARY KEY,
    tenant INTEGER NOT NULL,
    state INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    payload TEXT NOT NULL
);
```

从 id=1 开始，tenant=(id*37)%1000；state=1 当 id%101=0，否则 0；amount=(id*17)%10000；payload 为 128 个 ASCII x。E01 每个查询返回 10 或 100 行；通过 Python 预计算结果并进行逐查询核对。E02 用 tenant 与 state 两个索引及 `ANALYZE` 比较，独立校验聚合结果。

## 方法与限制

- 固定基础种子 20261204；每轮同类配置使用相同查询序列。每轮随机排列配置顺序；线程调度不是确定性的。
- 每次使用新数据库。4 KiB 页、每连接 32 MiB page cache 上限、关闭 mmap，temp_store=MEMORY。查询预热最多 50 次；不进行 OS 冷缓存清理。
- E03 单写连接、2,000 行插入、无二级索引、每批 1/20/100 行。计入自动 checkpoint；单列另计最终手动 TRUNCATE checkpoint。NORMAL 与 FULL 不保证相同断电持久性。
- E04 固定 2,400 次不重叠记录更新、10 行/事务、1/2/4 写连接。每次事务计时包含 BEGIN、SQL、COMMIT、忙等待和应用层重试。busy 字段为返回应用层的 SQLITE_BUSY 或 SQLITE_LOCKED 次数；不是全部锁等待。失败回滚后有界重试，超出重试预算将终止实验。
- E05：10,000 行、覆盖索引、一个写连接每次更新 10 条随机记录，三个读连接。约 90% 为租户选择性查询，约 10% 为半表范围聚合；每连接闭环运行约 0.8 秒。吞吐量根据所有线程起止时间计算，允许最后一个已开始事务/查询结束；读取成功数量、错误次数和各读类延迟分开记录。E05 验证读结果基数和非空聚合、最终逐行增量正确性，但未进行并发历史的线性化验证。
- E06 禁用自动 checkpoint；300 个单行提交；有/无持有读快照的连接；核对 PASSIVE 和 TRUNCATE 的三个返回字段；验证旧快照与新提交可见性；释放快照后再 TRUNCATE。
- 延迟分位使用 nearest-rank；P99 是每次实验样本的 P99，再取三次 P99 的中位数，而非合并样本的 P99。E03 100 行批量仅 20 个事务样本/轮，P99 等于最大值，不应视为可靠尾部估计。
- Python 驱动、GIL、内存分配、共享容器、OverlayFS、短时实验均影响绝对值；本包不是正式硬件性能承诺或 ForgeLab 阶段验收。WAL 文件大小为磁盘文件逻辑长度，不等于待 checkpoint 字节数或实际写放大。
- DuckDB 未安装，本次不执行跨引擎基准，也不声称测得 DuckDB 的性能。建议在独立分析实验中对同一数据和 SQL、公平设置线程数与缓存条件，并验证结果等价性。
