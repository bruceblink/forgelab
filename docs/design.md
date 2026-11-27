# ForgeLab 详细设计方案

版本：0.1
日期：2026-11-27
状态：产品与技术设计基线

## 1. 项目概述

ForgeLab 是一个面向已有编程基础、希望进阶中高级工程能力的互动学习平台。它借鉴 Brilliant 的“通过问题和即时反馈学习”方式，但不复制其泛 STEM 定位，而是聚焦可运行的后端、并发、分布式和系统工程实验。

核心承诺：用户不是看完一节视频，而是能运行一个系统、制造一次故障、观察指标、解释原因，并完成修复。

### 1.1 目标用户

1. 1–8 年经验的 Go、Java 或 Rust 后端工程师。
2. 能写业务代码，但对并发、网络、存储、故障恢复和性能分析缺少系统训练的人。
3. 准备从中级走向高级工程师、技术负责人或系统架构方向的人。
4. 希望通过真实实验学习，而不是只刷题或看视频的人。

### 1.2 语言定位

- Go：主路线，强调并发、服务、消息、性能和部署。
- Rust：网络、内存安全、异步运行时、可靠性和高性能边界。
- Java：Spring Boot、Quarkus、JVM、线程模型、GC、企业级服务设计。
- Elixir：OTP、监督树、容错和消息并发，作为专题和对照语言。

Java 不是附属内容。它应覆盖用户现实工作中最常见的企业系统，同时与 Go/Rust 形成工程权衡对比。

### 1.3 非目标

- 不在 MVP 阶段做覆盖所有语言的课程市场。
- 不把 AI 生成答案当作教学核心。
- 不允许运行任意用户代码访问宿主机、内网或云凭据。
- 不在第一阶段开发原生移动 App。
- 不以证书替代真实能力证明。

## 2. 产品差异化

### 2.1 与视频课程的区别

视频传递知识，ForgeLab 训练决策。每个实验要求用户对真实问题做出选择，例如：

- 为什么 context cancellation 没有传到所有 goroutine？
- Kafka 消费者重平衡后如何避免重复副作用？
- Rust future 持有锁为何导致吞吐下降？
- Java 虚拟线程是否真的适合当前 I/O 模型？
- OTP supervisor 应该重启 worker 还是让请求失败？

### 2.2 与刷题平台的区别

刷题通常验证一个函数的输出。ForgeLab 验证系统行为：延迟、吞吐、资源占用、故障恢复、幂等性、可观测性和部署结果。

### 2.3 与 Brilliant 的关系

借鉴其互动、分步反馈和学习路径，不复制其数学内容。ForgeLab 的壁垒来自：

- 真实工程场景和可复现实验；
- 多语言同题对照；
- 故障注入与指标解释；
- 与开源项目和作者实践的连接；
- 面向中文后端工程师的内容和社区。

## 3. MVP 产品范围

### 3.1 首条学习路线：后端并发与可靠性

建议 10 个实验：

1. Go `errgroup`：取消传播、错误聚合和 goroutine 泄漏。
2. Go `context`：超时、级联取消和资源回收。
3. Go `pprof`：CPU、内存和阻塞分析。
4. Java Executor/CompletableFuture：线程池隔离与背压。
5. Java Spring Boot：超时、重试和幂等接口。
6. Java Quarkus：启动速度、内存与原生镜像权衡。
7. Rust Tokio：任务取消、select 和异步锁。
8. 消息消费：Kafka/NATS 重试、提交和重复处理。
9. 存储一致性：事务、幂等键和中断恢复。
10. 多语言对照：同一服务在 Go、Rust、Java 的延迟和资源曲线。

每个实验控制在 20–45 分钟，必须能独立完成并产生可验证结果。

### 3.2 单个实验结构

```text
Experiment
├── problem.md       # 业务背景与故障现象
├── starter/         # 有缺陷或待实现代码
├── contract/        # 输入、输出和行为约束
├── tests/           # 自动验收测试
├── observe/         # 指标、日志、trace 采集脚本
├── hints/           # 分层提示，避免直接给答案
├── solution/        # 参考修复与解释
└── rubric.yaml      # 评分规则
```

用户流程：理解场景 → 运行基线 → 修改代码 → 执行测试 → 查看指标 → 回答复盘问题 → 解锁下一实验。

### 3.3 评分

评分不只看测试是否通过：

- 正确性 40%：功能和边界测试。
- 可靠性 25%：取消、重试、恢复和幂等。
- 性能 15%：相对基线的延迟/吞吐改进。
- 可观测性 10%：日志、指标和 trace 是否足够定位问题。
- 解释能力 10%：用文字说明根因和取舍。

## 4. 总体架构

```text
Browser
  │ HTTPS
  ▼
Web App (React/Nitro)
  │ REST/JSON + SSE
  ▼
API Service (Go)
  ├── Auth / Users / Billing
  ├── Course / Experiment / Progress
  ├── Submission API
  └── Admin / Content API
       │
       ├── PostgreSQL
       ├── Object Storage (assets/logs)
       └── Queue (NATS JetStream)
             │
             ▼
      Runner Scheduler
             │
             ▼
  Isolated Runner Pool
  ├── Go runner
  ├── Rust runner
  ├── Java runner
  └── Elixir runner
```

### 4.1 服务边界

**Web App**：页面、编辑器、课程导航、结果展示，不执行实验代码。

**API Service**：认证、课程内容、进度、提交、计费状态和审计。

**Scheduler**：根据语言、资源需求和队列优先级分配执行任务。

**Runner**：一次性执行单个实验。执行结束后销毁，不保留用户进程。

**Content Registry**：课程和实验版本化。课程内容与执行镜像通过版本绑定，确保历史提交可复现。

## 5. 实验沙箱设计

### 5.1 安全原则

1. 每次运行使用一次性 rootless 容器或 microVM。
2. 默认无外网、无宿主机挂载、只读基础镜像。
3. CPU、内存、磁盘、进程数和运行时间全部限额。
4. 删除所有环境变量中的密钥，禁止访问 Docker socket。
5. 只通过受控协议上传代码和返回结果。
6. 输出日志截断，防止内存和存储耗尽。
7. 记录实验镜像、代码哈希、测试版本和资源配置。

MVP 可以先使用隔离容器加 seccomp、cgroup 和网络 namespace；规模化后再评估 Firecracker 或 Render Sandboxes。不要在第一版自行实现容器隔离。

### 5.2 执行状态机

```text
QUEUED → STARTING → RUNNING → TESTING → SUCCEEDED
                         ├──────→ FAILED
                         ├──────→ TIMEOUT
                         └──────→ CANCELLED
```

所有状态转换带版本号和幂等键。客户端断线不等于任务取消，取消必须由显式 API 请求触发。

### 5.3 资源预算

MVP 单次运行建议：

- CPU：1 vCPU
- 内存：512 MB
- 时间：60 秒
- 临时磁盘：256 MB
- 最大日志：2 MB
- 最大进程数：64
- 网络：默认关闭

不同实验可声明更高预算，但必须由管理员审核。

## 6. 数据模型

核心表：

- `users(id, email, plan, created_at)`
- `courses(id, slug, version, status)`
- `modules(id, course_id, position, title)`
- `experiments(id, module_id, slug, version, language, image_digest)`
- `experiment_attempts(id, user_id, experiment_id, status, score, code_hash)`
- `runs(id, attempt_id, runner_id, state, started_at, finished_at)`
- `run_events(id, run_id, seq, type, payload, created_at)`
- `entitlements(user_id, product, expires_at)`
- `audit_events(id, actor_id, action, resource, created_at)`

要求：

- 所有公共写操作带 idempotency key。
- 课程和实验使用不可变版本，修订产生新版本。
- 运行结果只引用对象存储中的压缩日志和指标。
- 删除用户时执行数据最小化和关联资源清理。

## 7. API 草案

```http
GET  /api/v1/courses
GET  /api/v1/courses/{slug}
GET  /api/v1/experiments/{id}
POST /api/v1/experiments/{id}/runs
GET  /api/v1/runs/{id}
POST /api/v1/runs/{id}/cancel
POST /api/v1/attempts/{id}/reflection
GET  /api/v1/me/progress
```

`POST /runs` 返回 `202 Accepted` 和 `run_id`。客户端使用 SSE 订阅日志和状态，也支持轮询兜底。

错误模型统一为：

```json
{
  "code": "RUN_QUOTA_EXCEEDED",
  "message": "daily run quota exceeded",
  "request_id": "..."
}
```

## 8. 技术栈选择

### 8.1 为什么 API 用 Go

- 并发模型和部署形态适合运行队列、SSE 和 worker。
- 单一静态二进制便于部署。
- 与首条课程路线一致，项目本身也可作为学习样例。

### 8.2 Rust 的位置

Rust 不必承担全部平台业务。优先用于：

- 高性能实验 runner；
- 网络协议、文件传输和资源安全实验；
- 需要严格内存安全边界的执行组件。

### 8.3 Java 的位置

Java 重点做真实企业工程路线：

- Spring Boot 服务治理、事务和线程池；
- Quarkus 启动、内存、容器和 Native；
- JVM GC、JFR、async-profiler 和虚拟线程；
- 与 Go/Rust 进行同场景性能和维护成本比较。

### 8.4 Elixir 的位置

Elixir 作为 OTP 专题：监督树、进程隔离、重启策略、GenServer 和消息系统。不建议在 MVP 中用 Elixir 重写平台核心。

## 9. 内容生产流程

1. 选择一个真实工程问题。
2. 写出故障现象和可观测信号。
3. 制作最小可复现实验。
4. 定义行为契约和自动验收测试。
5. 编写分级提示和参考解法。
6. 由另一名工程师盲测。
7. 记录完成率、失败点和耗时。
8. 版本化发布。

内容质量门槛：一个实验必须能让用户观察到“修复前后差异”，否则改成阅读材料，不占用交互开发成本。

## 10. 商业模式

### 10.1 免费层

- 3 个基础实验。
- 每日有限运行次数。
- 公开进度和基础指标。

### 10.2 个人订阅

建议初始验证价：¥29–59/月，或 ¥299–499/年。订阅解锁完整路线、更多运行额度、历史结果、进阶提示和 AI 复盘。

### 10.3 团队版

面向小型研发团队，提供私有实验、团队进度、统一账单和学习报告。不要在 MVP 阶段做复杂的企业权限矩阵。

### 10.4 关键商业指标

- 激活率：注册后完成第一个实验的比例。
- 实验完成率：开始实验后通过验收的比例。
- 7 日留存和 30 日留存。
- 免费到付费转化率。
- 单个付费用户每月完成实验数。
- 每次运行成本和毛利。

首个商业验证门槛：20 名测试用户中至少 8 人完成 3 个实验，至少 3 人愿意支付首月费用。否则先改定位或内容，不继续扩展平台。

## 11. 里程碑

### M0：两周，验证内容

- 3 个 Go 实验，使用本地 Docker。
- 静态课程页和运行结果页。
- 10 名目标用户试用。

验收：至少 5 人完成全部实验；每人提交一条有效复盘。

### M1：四到六周，MVP

- 登录、进度、实验执行器、PostgreSQL、队列、基础计费状态。
- 10 个实验，包含 Go、Java、Rust 对照。

验收：连续运行 100 次实验无越权；任务取消和超时可恢复；结果可追溯。

### M2：两到三个月，付费验证

- 订阅支付、配额、个人仪表盘。
- 公开路线页和内容 SEO。
- 20–50 名真实用户。

验收：至少 3 名用户完成付费；运行成本和收入可测量。

### M3：三到六个月，差异化

- Java/JVM 深度路线。
- Rust 网络与可靠性路线。
- Elixir OTP 专题。
- 团队版试点。

## 12. 风险与应对

**内容成本过高**：先做 3 个高质量实验，不做大课程目录。

**沙箱安全风险**：使用成熟隔离技术，不自行执行不可信代码。

**获客困难**：通过开源实验仓库、技术文章、项目源码和你的 GitHub 影响力获客。

**用户只试用不付费**：尽早测试付费，不把“点赞”和“注册”当作需求验证。

**AI 替代课程**：把 AI 用作提示、错误解释和复盘，而不是生成整套答案；核心价值是可验证运行环境。

**多语言分散精力**：Go 做主线，Java/Rust 做对照，Elixir 做专题，不同步铺满四条路线。

## 13. 首周执行计划

1. 确定品牌名 ForgeLab，建立本地仓库。
2. 编写 `errgroup` 实验的故障版本、测试和解答。
3. 编写 Java Executor 对照实验的故障版本。
4. 编写 Rust Tokio cancellation 对照实验。
5. 做一个只读课程目录页面。
6. 邀请 3–5 名后端开发者体验，不询问“喜欢吗”，只观察是否完成、卡在哪里、是否愿意付费。

## 14. 最终建议

这不是一个适合一次性“大平台开发”的项目，而是一个适合持续迭代的内容产品。先用真实实验验证学习价值，再建设执行平台；先验证付费，再扩展语言和功能。你的个人项目和开源贡献应成为内容来源和信任背书，而不是把所有项目都迁移进平台。
