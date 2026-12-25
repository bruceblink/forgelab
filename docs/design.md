# ForgeLab 目标架构

当前目标设计，非已完成实现。执行语义只由 [统一 Runner Contract](../runner/contract/contract.md) 定义；实施顺序见 [唯一开发计划](../DEVELOPMENT_PLAN.md)。基础环境身份见 [环境锁](../runner/platform-environment.lock.json)；一次性 G6 验收冻结执行核心后，按负责人 2026-12-26 新决策完成独立前端 F 阶段，重新验收准确产品发行。A 与 F 关闭后普通开发只扩展实验。历史架构描述可在 [固定基线](https://github.com/bruceblink/forgelab/blob/935483de34016424a6efdf7d4073358550ab4c15/docs/design.md) 查阅。

```mermaid
flowchart TD
  U[Browser Workspace] --> R[Registry and Manifest]
  U --> H[Host Supervisor]
  R --> H
  H --> W[Dedicated Web Worker]
  W --> G[Unkernel Linux ARM64 Guest]
  G --> C[Complete Go Module compile link test]
  C --> W
  W --> V[Host result validation]
  V --> U
  U --> D[IndexedDB local history]
  B[Trusted Module Builder] --> A[Verified static release assets]
  A --> R
  A --> W
  K[Keystone Phoenix identity and entitlements] --> U
```

## 职责与依赖

- Browser Workspace：当前实现包含实验导航、编辑器、运行控制、Runtime Inspector 和结构化结果；VNext 将按 [产品设计](../DESIGN.md) 彻底重写表示层。新前端仅以类型化接口使用当前真实 Registry/Host Supervisor/Worker，真实运行核不重写，不直接启动 Guest、不自行授予 accepted。
- Experiment Registry：固定实验身份、Manifest、授权编辑范围、制品摘要与资源根。只能从经校验的构建产物生成。
- Host Supervisor / Result Validator：统一请求、终态 latch、取消/deadline、证据集合与结果重算、Worker terminate。只接受固定身份，不从输入拼接命令。
- Dedicated Web Worker / Unkernel Guest：一次运行一次隔离；验证同源资源、只读输入与私有临时工作区。完整 module 的自有 package 在 Guest 编译、链接和测试，固定标准库/外部 archive 可预制。正常终态先 Guest stop，再 Worker terminate；强制结束不能冒充 OS 资源回收证明。
- Trusted Module Builder：在可信构建阶段联网核验固定来源、依赖、许可证、Go 工具链；生成 inventory、DAG、配方、Manifest、制品、registry。用户运行不联网下载依赖、不调用宿主命令、不挂载主机目录。
- Local Data：IndexedDB 保存草稿、历史证据与进度；缓存按发行身份绑定，不混用版本；历史结果只读保留，草稿可显式导出并在新 allowlist 下导入。不保存 Token。
- 外部边界：Cloudflare Pages 仅静态托管；Keystone Phoenix 负责身份与权益。UI 门控不是服务端授权。无远程执行、容器池、数据库/消息队列或 Wisp 代理。

## 目录边界

`web/` 当前浏览器应用及执行实现；VNext 隔离候选前端（候选 `web-next/`）仅在 F1 启动后建立，保留现行生产入口与执行内核；`runner/contract/` 唯一规范与一致性产物；`experiments/` 正式实验源码与测试，只有通过 registry 和 Guest 验收者才是用户可运行版本；`research/` 原型与历史证据，绝不自动注册或发布；`scripts/` 可信构建与发行检查；`docs/` 架构、领域设计与证据引用。无需为了目录美观迁移现有源码。

## 资源、安全和发布

Local-first、Unkernel-only、Go 1.27.4、linux/arm64、单 vCPU、CGO_ENABLED=0；固定预算以契约为准。禁止旧固定二进制、单文件或兼容执行分支作为目标实现。诊断/原生参考不属于用户后端，不可作为 v2 成功判定。WebAssembly/Worker 隔离不等于已认证多租户沙箱，客户端证据不是服务端可信证明。tmpfs 内恢复不等于物理持久性。公开分发前核验实际 release 的许可及对应源码、真实 Access/鉴权、静态资源和缓存；不绕过既有门禁。

G0–G5 已完成，G6 仍待完整核心冻结；环境锁不是核心验收。F 阶段只新增产品化前端，严格保留运行时与真实数据安全边界。A/F 验收后新增实验只提供数据、源码和验收证据，不扩展共享架构。仅必要的安全/正确性维护使用独立流程；未经授权不发布。
