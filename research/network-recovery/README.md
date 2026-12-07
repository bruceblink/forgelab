# Network Recovery Research: TCP RTO vs QUIC PTO

**调度状态（2026-12-07）：** 本研究冻结新增实施及正式 600 次试验，待 [唯一线性开发计划](../../DEVELOPMENT_PLAN.md) 的 Runner v2 闭环及网络能力准入完成后再评估。保留原始证据，不是用户执行后端。

状态：独立原生 Linux 研究实现，待正式重复试验与审查。单次 smoke 结果与运行状态见 evidence/SMOKE.md（如已归档）；不以单次测量给出性能结论。本目录是独立原生 Linux 研究材料，不是 ForgeLab 浏览器 Registry 实验、Runner、服务或部署产物。当前统一 Runner Contract 与 Unkernel-only、Local-first 约束不变。

来源：[从 TCP RTO 到 QUIC PTO：弱网恢复为什么不能只看“超时”](https://app.notion.com/p/42b5c571bb7d81389344ef7de9174697)（2026-12-03）、[RFC 6298](https://www.rfc-editor.org/rfc/rfc6298)、[RFC 9002](https://www.rfc-editor.org/rfc/rfc9002)、[RFC 8985](https://www.rfc-editor.org/rfc/rfc8985)、[tc-netem(8)](https://man7.org/linux/man-pages/man8/tc-netem.8.html)。

## 执行边界与依赖

ForgeLab 的用户实验执行引擎是 Unkernel。此目录是研究材料，不注册为浏览器实验，不改变 Runner Contract，也不把宿主 Linux 执行结果当作 ForgeLab Guest 证据。Unkernel 是否支持网络命名空间、veth 和 tc-netem，必须由单独的 Guest 能力审查确认；本次不假设支持。

正式重复运行使用 `formal.py`。它默认目标标记为 `unkernel`，只有显式提供经过审查的 Runner adapter 和 `--execute` 才会启动实验。没有 adapter 时只生成 600 次固定矩阵，不执行试验。现有 `run.sh` 是 Linux namespace/netem 参考 adapter，不是 ForgeLab 的执行后端。Ubuntu 22.04 仅可作为独立研究主机的可选环境，不能写成 ForgeLab 运行环境。需要 Go 1.27.4、Python 3、iproute2、ethtool、openssl、iputils-ping、coreutils；依赖固定 quic-go v0.54.1，使用其公开 logging.ConnectionTracer API。

首次联网解析依赖仅在构建阶段执行；实验命名空间无默认路由。go.mod 与 go.sum 由实际 Go 1.27.4 依赖解析生成并锁定；构建使用 -mod=readonly，并保留依赖图、二进制摘要。

```sh
cd research/network-recovery
go version
go mod download
go mod verify
go test ./...
go test -race ./...
go vet ./...
python3 -m unittest -v test_analyze
bash -n run.sh
mkdir -p bin results
go build -mod=readonly -trimpath -o bin/recovery .
go list -m all > results/modules.txt
sha256sum bin/recovery > results/binary.sha256
```

如果选择运行现有 Linux namespace adapter，可在独立隔离主机中安装 iproute2、ethtool、openssl、iputils-ping、python3 和 coreutils。Ubuntu 22.04 只是该 adapter 的可选主机环境，不是 ForgeLab 或 Unkernel 的执行环境。Go 版本须独立核实。仅 build/test 不证明网络试验已执行。

## 正式 600 次试验

生成确定性顺序、断点文件和统计产物：

```sh
python3 formal.py --root results/formal --reps 20 --seed 20261204
python3 -m unittest -v test_formal.py test_analyze.py
```

上面的命令只生成 5 场景 × 2 协议 × 3 进度截止策略 × 20 次的 600 条计划，不执行网络试验。正式执行必须提供已审查的 Unkernel adapter：

```sh
python3 formal.py --root results/formal --reps 20 --seed 20261204 \
  --runner 'path/to/unkernel-adapter {protocol} {scenario} {idle} {output}' \
  --execute --resume
```

每次 trial 使用独立目录和 `trial_seed = seed + index`，通过 `NETEM_SEED` 传给 adapter。已有完整且通过原始证据校验的 trial 在 `--resume` 下跳过。失败会分类为 `deadline_or_progress_timeout`、`transport_or_protocol_error`、`harness_error` 或 `evidence_invalid`；原始文件不删除。输出包括 `formal-manifest.json`、`formal-status.jsonl`、`aggregate.json`、`aggregate.csv` 和 `completion.svg`。统计只纳入 `summary.valid=true` 的 trial，并保留无效数量和原因。

当前没有 Unkernel 网络 adapter，也没有执行 600 次正式实验。不得把计划文件、旧 12 次 smoke 或任何模拟结果当作正式证据。

## 单次执行

```sh
sudo bash run.sh tcp baseline 0s results/tcp-baseline-0s-01
sudo bash run.sh quic baseline 0s results/quic-baseline-0s-01
sudo bash run.sh tcp outage 3s results/tcp-outage-3s-01
sudo bash run.sh quic outage 10s results/quic-outage-10s-01
sudo env OVERALL_SECONDS=4 bash run.sh quic outage 0s results/quic-outage-hard4-01
sudo python3 analyze.py results/tcp-baseline-0s-01 results/quic-baseline-0s-01
```

结果目录不得存在，父目录需存在。root 结果目录为 0700，可用 sudo 读取分析；需要普通用户访问时只把本次结果复制到用户目录，注意临时私钥不必归档。失败保留原始证据；脚本退出时删除本次创建的命名空间，SIGKILL 或宿主机崩溃可能需要人工检查残留。不要删除其他命名空间。可在明确支持 netem seed 的内核与 iproute2 上通过 sudo env NETEM_SEED=123 bash run.sh ... 使用固定种子；不支持时失败而非静默退化。即便种子相同，协议分包/发送顺序不同，不能声称两者遭遇完全相同的逐包丢失。

## 控制变量与网络场景

Client (10.77.1.2) -- Router (10.77.1.1 / 10.77.2.1) -- Server (10.77.2.2)。两个独立 veth 网段，路由器的两个出接口各自注入 netem（接收侧前方，避免直接在 TCP 发送接口模拟），禁用各端 veth 的 TSO/GSO/GRO，MTU 1500。预检查在注入前完成 ARP/可达性检查。只有 router namespace 开启 IPv4 转发；不更改宿主网络、服务或默认路由。

- baseline：双向各 40ms，目标基础 RTT 80ms。
- jitter：双向各 40ms，使用 tc netem 的 `distribution uniform` 生成 30ms 均匀抖动，无配置丢包；可能出现乱序。
- loss：双向各 40ms，各自随机丢包 2%。
- combined：双向各 40ms，使用 tc netem 的 `distribution uniform` 生成 30ms 均匀抖动，各自随机丢包 2%。
- outage：正常连接建立、业务开始约 2s 后，双向切换为 100% 丢包，约 4s 后恢复。两个 qdisc 顺序切换；切换时间及前后计数保存，可能丢弃队列中的包。

单流、TLS 1.3、证书校验、相同 4096 字节 payload、120 次逐块请求/回执、回执后间隔 25ms。业务确认是对端已验证的累计字节，不是本地 Write 成功、传输 ACK 或磁盘持久化。单连接单未完成请求，刻意强调尾部恢复与交互停滞，不测吞吐上限、多流 HOL、重连、续传或生产性能。TCP 使用 Linux 默认拥塞控制并记录配置；QUIC 使用所固定库的默认拥塞控制。二者的实现、拥塞控制、分包、ACK 策略和握手存在差异，不把结果直接归因为某一个计时器。

整体默认 45s（包括握手；可通过 OVERALL_SECONDS=1..120 覆盖，并按整体期限单独分组）；业务开始后，0s/3s/10s 进度截止时间分别代表关闭进度超时、严格策略、宽松策略。每次有效回执重置进度截止时间，但不延长整体 deadline。没有断线重连。QUIC 内部空闲与握手计时器独立且高于默认 45s 整体时限；非默认值须考虑内部协议计时器可能先到期。短策略退出后的恢复不可观测，属于删失数据。

## 重复运行

建议先逐个完成两协议 baseline，再完整运行 5 场景 x 2 协议 x 3 策略 x 至少 20 次（600 次）。随机丢包需要重复统计；同一机器顺序执行，避免并发资源干扰；记录运行顺序、内核版本、依赖图、机器负载、时钟是否跳变。以下为确定性打乱顺序的运行器，可先令 REPS=1 做 30 次 smoke；正式运行 REPS=20。不同 trial 使用全新 namespace 与连接。由用户执行，不会自动发起运行。

```sh
REPS=1 python3 - <<'PY' > results/order.txt
import itertools, os, random
reps=int(os.environ["REPS"])
rows=list(itertools.product(("tcp","quic"),("baseline","jitter","loss","combined","outage"),("0s","3s","10s"),range(1,reps+1)))
random.Random(20261204).shuffle(rows)
for r in rows: print(*r)
PY
while read -r proto scenario idle rep; do
  sudo bash run.sh "$proto" "$scenario" "$idle" "results/$proto-$scenario-$idle-$rep" || break
done < results/order.txt
sudo python3 analyze.py results/tcp-* results/quic-* > results/aggregate.json
```

## 指标、证据与分析

每个 trial 保存 config.json、environment.txt、preflight.txt、client.jsonl/server.jsonl（事件含进程相对单调时间 t_us 与同一宿主 Unix ns 时间）、client.exit、server.exit、network.jsonl、qdisc.txt、两端 /proc/net/netstat 前后快照和 stderr。分析器输出 summary.json 或按条件分组的 aggregate.json。不同进程关联依赖同一宿主的墙钟；避免 NTP 跳变并核对 network 时间顺序。保留全部原始 trial，不删除失败或缺失记录。invalid 不计入有效业务分组；必须报告并调查数量。

- TCP_INFO 每 20ms 采样 SRTT、RTTVAR、内核 RTO、backoff、重传和拥塞窗口；支持时额外记录每连接 total_rto、total_rto_recoveries 与 total_rto_time_ms（通过返回 optlen 判断，旧内核缺失时为 null）。字段单位微秒/段，未采集到的状态不得推断为 0 次。RTO 累计计数的变化时间只精确到采样间隔，不是精确计时器事件。Linux TcpExtTCPTimeouts、TCPLossProbes、TCPFastRetrans 是隔离 namespace 的前后差值（包含连接建立及终止期），并非精确每连接 RTO 事件时间。需精确 RTO 时间线时，在独立 VM 审查内核 tcp_retransmit_timer 的 tracepoint/kprobe/BPF 可用性并按网络命名空间及 socket 过滤；此版本不声称已提供该证据。TCP RACK/TLP、快速重传和 RTO 不可混同。
- QUIC tracer 记录计时器实际到期类型、连续 PTO count、已确认与已判丢包、SRTT、RTTVAR、peer max_ack_delay、计时器调度时间。PTO expiry 与 packet_lost 独立。分析器按 work_start 至 task_end 的应用阶段统计两端指标，并计算 RFC 9002 基础 PTO 估计（G=1ms，未计退避，仅应用数据空间近似）。该估计不等于实际调度时长。QUIC metrics 是事件采样，TCP 是时间采样；分布不可视为同权重的 RTT 独立样本。
- 时间线：sudo python3 timeline.py results/quic-outage-10s-01 > timeline.csv 可将客户端、服务端和路由器事件合并为 CSV，保留原始时间戳、RTO/PTO 事件、业务确认及状态。跨进程时间对齐使用墙钟，持续时间优先使用各进程单调时钟。
- 业务层：有效回执的累计字节、回执间隔（含应用 pacing）、最后进度到终态的停滞时间、完成率与任务时长。
- outage 恢复时间：双向恢复配置完成至首个有效业务回执；短策略退出或截至终态未恢复则为删失，不用 0 或无限大代替。outage_not_applied 单独标记，不与已注入样本合并解释。
- 分位数采用 nearest-rank；汇总按 trial 而非把所有包当独立观测。汇总输出所有状态、完成率、观测恢复时间与删失数量。条件内若有无效 trial，报告原始/有效数量与原因；勿只报成功任务。

验证假设（非结果）：
1. baseline vs jitter：先检验实测 SRTT 分布是否近似，再观察 RTTVAR 和计时器变化；配置相同不等于实测均值相同。
2. loss vs baseline：传输丢包检测、重传/PTO 是否增加，业务回执间隔是否变长。
3. outage：将 0s/3s/10s 的完成率、截止时间退出、已观察恢复时间和删失并列；同一实验策略不代表同一随机轨迹。
4. QUIC PTO 并不自动标记既有分组丢失。TCP 总重传量并非 RTO 次数。连接仍然存在、业务进度增长、任务尚未超时是三个不同命题。
5. 不从平均值或单次运行宣称 QUIC 普遍更快。实际结果写入独立 evidence 记录，附 commit、依赖锁、内核/工具版本、原始结果与异常。

## 验收门禁

已执行：Go 1.27.4 依赖解析与校验、测试/race/vet、两协议稳定/抖动/随机丢包完成、3s 业务停滞截止、10s 断网恢复、4s 整体 deadline 截止负向、qdisc 注入和 namespace 清理。实测证据见 evidence/SMOKE.md。待执行：完整场景矩阵、每单元至少 20 次重复、Ubuntu 22.04/arm64 复测、依赖许可证与安全审查、精确事件级 RTO trace（若需要）、PR/CI 审阅。不得以模拟数据或代码存在替代上述验收。当前不注册浏览器实验、不发布、不合并未验收 PR。后续若 Unkernel 能力支持虚拟网络、tc 和完整依赖 module，再单独按统一契约设计真实 Guest 验收。
