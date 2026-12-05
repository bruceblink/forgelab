# Unkernel TCP/QUIC 网络恢复研究：候选计划与验收门禁

## 1. 当前证据与限制

基于 ForgeLab 主线 eac86d5bf1e38d0eea9426e1ca9fb1031ddffabc（PR #29）及固定 Unkernel release v0.3.0-261129-61519ce，源码 commit 61519ce4e5ce3a34fe06d72844a40dbe188673da。以 [统一 Runner Contract](../../runner/contract/contract.md) 为唯一执行规范，不建立第二套 Runner。

- [ForgeLab Guest 实现](https://github.com/bruceblink/forgelab/blob/eac86d5bf1e38d0eea9426e1ca9fb1031ddffabc/web/src/runtime/guest.mjs)：一次运行一独立 Worker，基础 initramfs、固定只读输入、无外部网络。完整 Module 新管线仍待实际验收；当前契约首个切片不支持任意 command package 额外链接。
- [开发计划](../../DEVELOPMENT_PLAN.md)：P6 多 Guest、虚拟网络待研究；无已验收的网络实验注册。
- [固定上游网络文档](https://github.com/pithings/unkernel/blob/61519ce4e5ce3a34fe06d72844a40dbe188673da/docs/1.sdk/3.network.md)：direct backend 使用 Node 宿主 socket；Wisp 仅 TCP，无通用 UDP、无入站；自定义 connect/lookup 不是报文级接口。不可用于公平 TCP/QUIC 报文故障注入。
- [固定上游内核 defconfig 补丁](https://github.com/pithings/unkernel/blob/61519ce4e5ce3a34fe06d72844a40dbe188673da/kernel/patches/linux/wasm-add-kw_defconfig.patch)：显式 CONFIG_NAMESPACES、CONFIG_VETH、CONFIG_INET，未找到显式 CONFIG_NET_SCH_NETEM，CONFIG_MODULES 未启用。源配置缺项不等于已实测内核不支持；不得从配置推断能力已通过。

**结论：BLOCKED。** 未验证 Guest 内部报文级注入、固定种子回读及统一完整 Module 执行。当前不提供运行命令，不使用原生 Linux fallback，不声称 Go 1.27.4 或真实 Guest 测试通过。

## 2. 正式矩阵

保留原研究的单连接、TLS 1.3、相同业务确认语义、120 × 4096 字节、25ms pacing、整体 45s、进度截止 0/3/10s，五种网络条件。每方向基础 40ms、均匀抖动 ±30ms、随机丢包 2%，outage 在 work_start 后约 2s 注入双向 100% 丢包约 4s。每条件 20 次，共 600 次。

计划模块使用固定版本 xorshift32、rejection sampling 和 Fisher–Yates，主种子 20261204；同场景/截止策略/重复编号的协议共享方向种子，方向种子互异，300 对互不重用。相同种子不保证相同逐包轨迹。该算法与未执行的上一版原生计划不同，不能混用；schema 固定绑定 Guest 运行时与 BLOCKED 状态。计划 SHA-256 针对排序键、无空白的 canonical JSON UTF-8 字节，不含文件末尾换行；校验不是可信服务端签名。只有版本化的新计划与独立验收可解除阻塞，禁止手动编辑 READY。

## 3. 优先验证的实现路线

优先在**同一独立 Unkernel Guest** 内使用三个互相隔离的网络命名空间、两对 veth、内部路由和双向接收侧报文级 qdisc，保持 Guest 外网关闭。不要求多个 Guest，不连接宿主网络。若固定内核不具备必要功能，先设计并审查上游 Unkernel 能力扩展与新固定发行包，而不是换宿主执行或打开 Wisp。若改用虚拟报文交换层，必须证明真实 Linux TCP 栈与 QUIC UDP 都穿过同一注入层；应用 sleep、流代理或在传输层之上丢消息均不能替代报文级模型。

正式执行前必须同时关闭以下门禁，均需实际 Guest 证据：
1. G1：统一完整 Module Runner 与 Go 1.27.4 ARM64 编译/链接/测试闭包通过；核对 quic-go v0.54.1 的所有活动包、依赖、许可证、测试变体。原双角色 command package 如需调整为固定测试入口，按现行契约完整编译，不裁剪源码、不预编译实验二进制；命名空间管理和采集必须经受审查的统一契约支持。
2. G2：在固定 release 的隔离 Guest 实测 TCP TLS 与 QUIC UDP/TLS、namespace/veth/路由、无外部连接、IPv4 转发、MTU/offload 和 TCP_INFO 支持；证明两个方向均经过注入接口。缺失或不支持直接阻塞。
3. G3：实测报文级五类配置及固定种子、实际参数回读、均匀分布表/算法身份、独立方向计数、blackhole 切换与恢复时间；无 seed 或分布回读不得以顺序种子代替。若缺 CONFIG_NET_SCH_NETEM 或必要工具，按上游审查流程固定新内核/输入制品；不安装宿主软件包。
4. G4：固定负载与真实双协议 baseline、严格/宽松截止和恢复、取消/超时/Worker 终止、重复启动、资源和输出预算。现行契约的 64 KiB 输出及 120s 上限必须遵守；原始 telemetry 若超出，先审查有界本地证据通道，不截断、不自动提高预算。
5. G5：原始证据闭环与真实 30 条 smoke-candidate，独立审查后冻结正式 600 条计划及运行时/制品身份。各次使用全新 Guest、严格串行，不把 smoke 计入正式样本。

## 4. 后续执行和证据规则（尚未实现）

沿用统一 Runner 生命周期、错误映射、固定 registry 和本地持久化，不在研究目录创建执行器。批次冻结计划摘要、实际 Manifest/source/effective module/依赖/二进制及 kernel/release 摘要、浏览器环境、实际注入配置、种子和探针结果。每个 trial 与 attempt ID 唯一，原始客户端/服务端/网络事件、退出及清理状态、实际 qdisc/注入参数和观测计数均需保留；按字节长度与 SHA-256 封存。通过同一批次的原始证据复算验证后原子登记 checkpoint；中断保留未封存 attempt，新 attempt 不覆盖。恢复校验既有计划、身份、seal 及 checkpoint；删除、变更或混入旧批次证据必须阻塞。当前没有已验证的 Guest 证据导入接口，故不提供虚假的断点运行或完成状态。

completed、progress_timeout、overall_deadline、transport_or_protocol_error 是有可验证终态的业务结果，均计入有效业务分母；不要自动重跑业务失败。工具错误、注入失败、证据损坏、身份不符、取消和未执行单列，不计入有效性能统计；查清工具错误后才允许显式新 attempt。按 trial 汇总完成率及 Wilson 区间、任务时长、最大回执间隔、SRTT/RTTVAR、TCP RTO 采样及 QUIC PTO 估计/实际到期分别统计。恢复前终止、恢复后无回执、未施加故障和观察到恢复分别报告；未观察不填零。保留所有 attempt，图表明确 PARTIAL/COMPLETE，完整 600 个有效业务终态才允许报告完整；不把已观测恢复的条件性分布当作普遍结论。

原生历史分析器可作为算法参考，但不能直接把原生结果导入 Guest 批次。新增计划模块没有声称实现这些后续接口或指标。历史 12 次 smoke 仅作修正前参考。
