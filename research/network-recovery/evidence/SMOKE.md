# 2026-12-04 Linux netem smoke 历史证据

> **历史证据，禁止作为正式 Unkernel 样本。** 这 12 次原生 Linux 试验发生在 PR #29 显式均匀抖动修正之前。它们不证明修正后的网络模型，更不证明 Unkernel 能力。旧摘要、归档和原始数值原样保留；当前主线源码不应与旧 source.sha256 强行匹配或重新签写。正式 Guest 试验尚未执行。

## 状态与证据

真实运行，不是模拟或合成数据。环境为既有隔离 ForgeLab Linux 云工作区的独立临时 clone，Linux 6.12.119-fly x86_64，Go 1.27.4，quic-go v0.54.1。未更改原有工作树、Runner、Registry、部署配置或生产网络；本次创建的 network namespace 已清理。实际构建二进制 SHA-256：44fcb742de9728eabce545a37ada57d8a719c0e6d2f093516344491a244af799。十二次最终 smoke 的 environment.txt 记录同一二进制摘要。NETEM_SEED=100，两个方向分别为 100 和 101。

- validation.txt：Go test、race、vet、module verify、Python 单元测试、Shell 语法检查、构建摘要和 namespace 清理检查。
- modules.txt：实际依赖图，配合 go.mod/go.sum。
- source.sha256：最终交付的源码摘要。
- smoke-summary.json：最终分析器重新读取 12 次最终试验得到的结构化汇总。
- smoke-raw.tar.gz：原始证据，包含 12 次最终 smoke 与两次被修订替代的开发期 baseline，合计 14 次。内含 MANIFEST.json，每条原始文件独立 SHA-256；archive.sha256 为整个压缩包摘要。未包含 TLS 私钥、证书或 readiness 文件。
- 初始 TCP/QUIC baseline 归于 superseded-development/；初始 QUIC 的正常关闭被误记为 server exit 1，已修复并重新验证。最终 10 次默认 45s 试验在增加可配置 OVERALL_SECONDS 参数前执行，后两次 4s 整体 deadline 在增加该参数后执行；默认配置和 Go 二进制相同。最终源码摘要不冒充早期脚本的同期摘要。

## 单次试验结果（不是正式性能结论）

所有最终 trial 的 analyzer valid=true；其中 8 次完成，4 次按策略截止。TCP/QUIC 基准、抖动、随机丢包三组各运行一次，断网 3s、10s、整体 4s 三组各运行一次。所有完成组客户端/服务端确认 491520 字节。所有截止组客户端确认 86016 字节。源文件与原始事件可核对。

| 场景 | TCP 状态/任务秒 | QUIC 状态/任务秒 |
| --- | --- | --- |
| baseline / 45s / idle 0 | completed / 13.198 | completed / 12.833 |
| jitter / 45s / idle 0 | completed / 14.772 | completed / 12.983 |
| loss / 45s / idle 0 | completed / 20.715 | completed / 13.865 |
| outage / 45s / idle 3s | progress_timeout / 5.421 | progress_timeout / 5.293 |
| outage / 45s / idle 10s | completed / 18.042 | completed / 19.761 |
| outage / 4s / idle 0 | overall_deadline / 4.001 | overall_deadline / 4.001 |

观察：
1. baseline/jitter 客户端 SRTT 均值相近（TCP 80.24/78.12ms，QUIC 80.65/81.05ms）。RTTVAR 中位数显著不同于稳定组（TCP 0.030/15.670ms；QUIC 0.074/20.117ms）；这里的“显著”仅描述数值幅度，不是统计显著性。业务回执间隔 P95 相应增大。TCP 内核 RTO 中位数 284/280ms，没有随 RTTVAR 同比例增加；QUIC 依据实际采样参数计算的理论基础 PTO 中位数 107.589/186.341ms，并非实际 timer expiry 时间。
2. 2% 随机丢包组 TCP 客户端 observed_retransmission_delta=9、observed_rto_delta=1；QUIC 客户端 PTO expiry=4、declared_lost_packets=9。这些指标不能等同。
3. 3s 业务停滞组均在网络恢复前退出；恢复时间被删失，不能填成 0。QUIC 客户端 PTO expiry=4，declared_lost_packets=0；观察到 PTO 到期不必伴随分组判丢。TCP 客户端 observed_rto_delta=3，最大 backoff=3。
4. 10s 业务停滞组均恢复并完成。TCP 从双向恢复配置完成到首个业务回执 415.281ms；QUIC 2567.453ms。最长实际回执间隔分别 4939.162ms、7050.340ms，均在 10s 以内。实际稳定黑洞配置区间约 4.17s（包含两次操作的调度开销，不等于严格 4.000s）。
5. 整体 4s 截止组即使关闭业务停滞超时，仍按 overall_deadline 终止，表明生命周期边界独立。
6. 仅 n=1 每个条件。协议分包不同、随机轨迹不同；事件采样和周期采样权重也不同。不推断 QUIC 或 TCP 的普遍性能优劣。待完成 combined、完整 30 单元矩阵、每单元至少 20 次、额外系统与硬件复测、依赖许可证及安全审查。当前未注册 ForgeLab 浏览器实验、未验收 Unkernel、未发布部署。

复核：
```sh
cd research/network-recovery
 # source.sha256 属于历史源码快照；不要用当前工作树验证该旧清单。
sha256sum -c evidence/archive.sha256
mkdir -p results/evidence-replay
tar -xzf evidence/smoke-raw.tar.gz -C results/evidence-replay
python3 analyze.py results/evidence-replay/final-smoke/* > results/replayed-summary.json
python3 timeline.py results/evidence-replay/final-smoke/quic-outage-10s-final > results/timeline-quic-outage.csv
```
复跑分析时 path 字段随解包目录变化；数值、状态应与 smoke-summary.json 对齐。原始业务日志不包含生产流量或个人业务数据。
