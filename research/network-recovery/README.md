# Network Recovery Research: TCP RTO vs QUIC PTO

**状态：研究候选，正式 Unkernel 实验尚未注册、未执行、未验收。**

ForgeLab 只使用 Unkernel ARM64 Guest，遵循 Local-first、统一 [Runner Contract](../../runner/contract/contract.md)、Go 1.27.4 和固定依赖闭包。Ubuntu、宿主 Linux namespace、宿主 tc netem、Node host sockets、Wisp 或远程执行均不是正式实验后端。现有 `main.go`、`tcp_linux.go`、`run.sh`、`analyze.py` 和 `timeline.py` 保留作原生 Linux 历史研究参考；不注册、不接入 Runner、不把原生测量当成 Guest 证据。原生实现的原始说明见 [PR #29 主线快照](https://github.com/bruceblink/forgelab/blob/eac86d5bf1e38d0eea9426e1ca9fb1031ddffabc/research/network-recovery/README.md)。

## 当前可验证交付

[Unkernel 实验设计与门禁](GUEST.md) 是本研究候选的唯一当前执行边界。离线计划模块使用标准 JavaScript，不调用宿主命令、网络或任何执行后端。Node 仅用于开发期生成和校验计划；将来的浏览器可直接复用纯模块。

```sh
node --test research/network-recovery/guest-plan.test.mjs
node research/network-recovery/guest-plan-cli.mjs plan guest-plan.json 20261204 20
node research/network-recovery/guest-plan-cli.mjs verify guest-plan.json
```

以上命令只生成 600 条计划和 SHA-256 摘要，不执行实验。计划固定标记 BLOCKED；修改运行时、顺序、种子或状态均不能通过复算校验。每组 20 次，5 场景 × 2 协议 × 3 业务停滞策略。30 次 smoke-candidate 使用独立计划（最后一个参数为 1），不得计入正式批次。

## 历史证据

[evidence/SMOKE.md](evidence/SMOKE.md) 保存 PR #29 抖动分布修正前的 12 次原生 Linux smoke。旧源码摘要和原始归档不修改、不重签，不混入 Guest 实验。即使重新运行旧分析器也不产生新的实测结果。

尚未有任何真实 Unkernel 网络 trial，600 次正式试验、断点执行、Guest 原始证据导入、失败分类和统计图表的集成验收均未完成。先关闭 GUEST.md 所列门禁，再由统一 Runner 的研发责任主体接入；严禁宿主执行 fallback。
