# LibreDesk Go 规则引擎可靠性研究

研究日期：2026-12-16（UTC+8）。唯一源码基线：[554b77bd6125e83a8262c7ad49a5ab506b0b7b3a](https://github.com/abhinavxd/libredesk/tree/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a)。

## 1. 研究结论

LibreDesk 当前采用业务数据库写入后调用内存规则队列的架构。对可丢弃的辅助自动化，它实现简单且可以隔离调用延迟。对必须执行的业务工作流，它不能保证业务提交与规则事件的原子性，也没有事件级持久化重试、处理确认和同会话执行排序。应按事件重要性选择机制，而不是一律替换为持久队列。

本研究区分三类证据：固定提交静态调用追踪、直接针对固定提交的 Engine 与假 Store 的测试（原生产函数保持不变）、独立 Go 模型与 SQLite 真实事务测试。没有连接生产 PostgreSQL、SMTP、WhatsApp 或 Webhook，不把模型测试结果冒充完整 LibreDesk 应用结果。

## 2. 真实调用与事务边界

### 2.1 初始化、共享队列、规则版本

- [cmd/main.go L238-L295](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/cmd/main.go#L238-L295)：初始化 Engine，与 Conversation Manager 相互注入依赖，取得系统用户 ID，再启动 worker pool。样例配置 worker_count=10（不是实际部署值）。
- [automation.go L32-L55、L96-L110](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/automation/automation.go#L32-L55)：共享 Channel，默认容量 10000；任务携带 conversation 快照、事件类型、previousValues，没有持久事件 ID、确认和重试记录。
- [automation.go L291-L345](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/automation/automation.go#L291-L345)：新会话、更新事件非阻塞发送；满载仅日志；关闭后直接返回。ByID 重新读取会话且没有 previousValues。
- [automation.go L347-L413、L443-L490](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/automation/automation.go#L347-L413)：worker 到处理时才筛选当前规则；并非入队时冻结规则版本。定时规则每小时触发，在 worker 中串行分页扫描，默认 90 天、每页 1000 条；无每个运行周期持久 checkpoint。队列中的状态快照与处理时规则版本可来自不同时刻。

### 2.2 新会话、入站消息

实际路径（用固定提交 git grep 全仓检索直接调用）：

- 邮件：ProcessIncomingMessage（message.go L982-L1070） -> InsertMessage -> ProcessIncomingMessageHooks。
- Live Chat：会话创建入口（cmd/chat.go L275-L305），或 ProcessIncomingLiveChatMessage（message.go L1169-L1193） -> InsertMessage -> ProcessIncomingMessageHooks。
- WhatsApp：ProcessIncomingWhatsAppMessage（message.go L1195-L1212） -> InsertMessage -> 更新最后入站时间 -> Hooks。
- 主动会话：CreateProactiveConversation（proactive.go L29-L81），在一个事务写入会话、团队、两条消息、campaign delivery，再提交；外层 cmd/widget_campaign_reply.go L80-L92 根据消息 ID 触发 Hooks。
- 其他联系消息：CreateContactMessage（message.go L604-L629） -> InsertMessage -> Hooks。

[InsertMessage、InsertMessageTx、AfterMessageInsert](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/conversation/message.go#L733-L840)：

1. Beginx。
2. InsertMessageTx：插消息、绑定媒体。
3. Commit。
4. AfterMessageInsert：参与者、最后消息信息、广播、Webhook；这些在提交后执行。
5. ProcessIncomingMessageHooks：等待时间、新会话事件或读取 preReopen 快照、ReOpenConversation、再次读取会话、入队、通知及 SLA。

[Hooks L1606-L1675](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/conversation/message.go#L1606-L1675)。这里的 previousValues 是重开之前的状态，不是整个消息事务的 before image。新会话 CreateConversation 独立写入（conversation.go L440-L483），初始消息可能另行提交；部分入口失败后尝试删除会话，属于补偿而不是共同事务。主动会话是业务数据事务更完整的例外，但同样在提交后入队。

风险：在第 3 步之后、第 5 步之前发生进程退出、读取失败或 Channel 满载，消息仍可能存在，而新会话或入站自动化事件缺失。长期定时规则不能普遍重建历史边沿事件，比如 previous_status 或消息事件的原始内容。

### 2.3 状态、优先级、分配

HTTP 入口：cmd/conversation.go L570、L612、L646、L695。规则动作同样调用这些业务函数，而不是直接执行 SQL。

- [状态 L1129-L1215](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/conversation/conversation.go#L1129-L1215)：读取旧状态，无变化时短路（Snoozed 例外），独立 Exec 更新，SLA，读取会话，Webhook，活动记录，可能 CSAT，最后入队。活动记录返回错误时，状态更新已执行，但规则入队可能没有发生。SQL [L606-L618](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/conversation/queries.sql#L606-L618) 仅按 UUID 更新，不含版本比较。
- [优先级 L1065-L1101](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/conversation/conversation.go#L1065-L1101)：读取旧值、独立 Exec、重新读取并入队，随后写活动记录。与状态路径的错误与副作用顺序不同。SQL L648-L652 无版本条件。
- [用户分配 L861-L881、L912-L959](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/conversation/conversation.go#L861-L959)：普通分配先读旧值，再独立更新，再执行 afterUserAssignedHooks（重新读取、Webhook、自动化、通知及活动）。另有 ClaimUnassignedConversation 单条条件更新，验证仍未分配、团队和用户可用性（queries.sql L570-L590）。这是可靠性正例，但其事件仍在 SQL 更新之后产生。
- [团队分配 L989-L1027](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/conversation/conversation.go#L989-L1027)：先读旧值，独立更新团队，记录活动；团队改变时另行移除用户、读取、应用 SLA、入队。它不是覆盖全部动作的业务事务。
- [autoassigner.go L256](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/autoassigner/autoassigner.go#L256)：自动分配使用 e.systemUser 调用 ClaimUnassignedConversation。若同会话恰在 automation suppress 窗口内，其独立来源也可能被过滤。此为条件性推论，不是生产事故统计。

并发风险：A/B 先后读取相同旧值，分别提交更新，然后读取结果时可能都看到 B 的更新。即使数据库行更新本身原子，业务事件可能错配；测试使用同步屏障强制形成此轨迹，无 Go 内存数据竞争。解决方式为同事务读锁或版本 CAS，使用 UPDATE RETURNING 的结果构造事件，不能靠事后再查。

### 2.4 出站消息、动作结果的不同含义

[message.go L632-L730](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/conversation/message.go#L632-L730)：QueueReply 将消息作为 Pending 插入数据库。返回成功意味着回复已排队，未必已发送。真正发送在 sendOutgoingMessage（L173-L292），接受后标记 Sent，再更新 SLA/时间戳并触发 ByID 规则。ByID 没有历史 before image。系统用户回复与 is_automated 消息由 [Message.ShouldEvaluateAutomation L390-L402](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/conversation/models/models.go#L390-L402) 防止回环。实际 send、status update 与 automation enqueue 不共享一个事务。

[evaluator.go L15-L55](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/automation/evaluator.go#L15-L55) -> [ApplyAction L1655-L1779](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/conversation/conversation.go#L1655-L1779)：

- 针对当前快照算条件；匹配后逐项调用 ApplyAction。空用户转换为系统用户。
- 某动作报错不停止后续动作。first-match 是条件命中即停止规则列表，不是全部动作成功才停止。
- 下一条规则仍基于最初传入的 conversation 参数进行判断；部分动作内部读取新状态。语义应明确区分事件快照、当前状态和动作前置条件。
- Webhook 动作为 TriggerWebhook，返回 void；[webhook.go L275-L315](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/webhook/webhook.go#L275-L315) 满载亦可丢弃，所以规则动作返回 nil 不是交付回执。
- 抑制通过 UUID 引用计数与 systemUserID 判断，不是互斥锁、持久因果身份或幂等。独立系统事件可能误抑制；人工事件仍可进队。系统自身同步动作回流被阻止，异步外部动作则应靠明确持久来源字段。

### 2.5 取消和关闭

[automation.go L130-L190](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/internal/automation/automation.go#L130-L190) 与 [main.go L410-L446](https://github.com/abhinavxd/libredesk/blob/554b77bd6125e83a8262c7ad49a5ab506b0b7b3a/cmd/main.go#L410-L446)。

- Run 的 ticker 分支直接向共享 Channel 发送，不受取消选择和 closedMu 保护。满载且消费者停止时，Run 不能返回；关闭 Channel 可引发发送 panic。真实 Engine 测试用虚拟时间和受控满载复现。
- worker 的 select 同时监听取消和接收，不提供保证 drain 的策略。主函数先等待 ctx.Done，再关闭组件；取消与关闭间存在 ingress 仍开的窗口。
- Close 持 closedMu 写锁等待 wg，而 worker 如果同步回调一个未被抑制的入队路径，会等待 closedMu 读锁。（模型注入回调证明条件性锁环；并未证明当前全部生产动作走该路径。已知正常 system actor 的同步 echo 可提前被抑制。）
- ApplyAction、定时扫描 Store 接口不传入 ctx；正在执行的动作或 SQL 不会因 worker 外层取消自动中断。
- Close 只等待 workers，没有等待 Run 的 ticker producer；初始化顺序若失控也需要避免 WaitGroup Add 与 Wait 竞态。

## 3. 实验与验收方法

固定提交真实 Engine 的样例配置、队列和调用均按源码使用。为可重复性，测试直接构造 Engine，注入可控制的 Store。未改变 automation.go 和 evaluator.go。时间触发用 testing/synctest 的虚拟时钟。其余 Go 测试独立实现最小模型与 SQLite。两层测试均在 Linux amd64 云环境中运行。原版 Go 版本 1.27.5，独立模块 Go 1.27.3。测试不是性能基准。

结果以随附真实日志为准。特别注意：故障复现测试 PASS 意味着观察到预期故障，不意味原引擎具备可靠交付保证。

### 3.1 原版引擎：五项新增直接测试

原有 internal/automation 测试通过（退出码 0，报告耗时 0.049s）。新增直接测试正常运行通过（0.039s）；使用 Race Detector 重复 3 轮通过（1.221s）。这不是全仓测试。

- 真实队列：不启动消费者，提交 5001 个 new 和 5001 个 update，接收各 5000、丢弃各 1。总计 10002、10000、2，丢失比例约 0.0200%。属于受控故障，不是生产概率。
- 真实一小时 ticker（testing/synctest 虚拟时间）：满载、取消不能退出，关闭引发 send on closed channel；测试恢复 panic 来验证现象。
- 真实 worker：先取消、等待唯一 worker 退出，再入队 500 个 new；队列接收 500、执行 0，Close 后仍有 500 个缓冲元素。
- 真实 evaluator：A 成功、B 注入 error、C 仍执行，first-match 跳过 D，正常释放抑制计数。此处 Store 是测试替身，不执行真实业务数据库写入。
- 真实两个 worker：同一 UUID 的状态快照按 1、2 入队，完成顺序为 2、1。通过屏障稳定复现。

### 3.2 独立基线模型：七项测试

- 容量 10000，无消费，提交 12000；成功 10000，丢失 2000（16.6667%）。
- 容量 1 且满载，定时发送取消后仍阻塞；关闭 panic；select 带 context 的对照返回 context.Canceled。
- 取消 worker 后仍可接受 500，执行 0。
- Close 在写锁内等待 worker；注入未被抑制的回调入队，观察 750ms 两方均无返回。子进程隔离了阻塞 goroutine；不是证明生产调用必定死锁。
- 并发快照：A 请求 open→pending，B 请求将状态设为 closed。A/B 事前都读到 open，事后都读到 closed，故事件为 open→closed 与 open→closed，真实变化则为 open→pending→closed。用 Mutex 和 Channel 编排顺序，无内存数据竞争。
- 引用计数从 2→1→0，agent 和计数归零后的系统事件入队；自身事件、独立同系统用户事件和未完全释放的系统事件被抑制。
- 同聚合先入 old 后入 new，完成顺序 new、old；部分动作成功后模拟整规则人工重放导致外部动作尝试 2 次而非 1 次。上游不包含该整规则自动重试行为。

注：并发快照中 B 的业务写入紧随 A 的实际状态变更，B 的读取却发生于 A 写入之前；B 的请求目标为 closed，不应把 B 的请求描述成已知其前态为 pending。

### 3.3 SQLite 真实事务对照：七项测试

环境：Go 1.27.3、Linux amd64、CGO=1、mattn/go-sqlite3 v1.14.32、验证复跑使用系统 SQLite 3.46.1。每项测试使用独立临时数据库。使用实际子进程 os.Exit(77)/(78) 注入业务 commit 后、外部副作用后故障。

1. 业务提交后直接退出 77：单独持久队列模式 business=closed、version=1、事件数=0；同事务 Outbox 模式 business=closed、version=1、事件数=1，重启领取及 ACK 成功。
2. 单独持久队列在 enqueue 成功后重开：恢复 1，ACK 1。证明持久队列只解决成功入队后的恢复问题。
3. 强制插入重复 event_id 违反唯一约束：第二次业务更新和 Outbox 同时回滚，原业务为 open、version=0，此前成功事件数仍为 1。
4. 持久队列 backlog：批量写入 12000 条后关闭重开，恢复 12000，丢失 0。不比较延迟与吞吐。
5. 两个 SQLite 连接并发以 version=0 更新同一业务：1 成功、1 version conflict；重读后更新产生版本 2，领取顺序 1、2，前序未 ACK 时后序不可领取。
6. 外部动作实际写进独立 SQLite sink 后退出 78，恢复前租约内不可领取；租约过期后第 2 次领取。旧令牌 ACK 和本地动作被拒绝。重复本地动作唯一记录不重复，独立外部 sink 唯一 effect=1，最后完整执行的本地 effect=2。
7. 失败动作重试：attempts=2、dead-letter=1、重复本地 effect=0、后续同聚合事件等待死信处置。

完整独立实验正常测试：14 个顶层测试全部 PASS（两个崩溃子用例均 PASS），验证复跑 0.991s。初始系统 SQLite 和内置 SQLite 的 Race Detector 整套运行均因故意构造的 Tick/Close 竞态失败。分离负向用例后：负对照退出码 1，实际输出 WARNING: DATA RACE；其余 13 项正向 Race Detector 测试重复 5 轮 PASS（6.709s）；go vet 通过，run-verified.sh 最终退出码 0。原版虚拟时钟测试的同步调度可建立额外 happens-before，不应因原版 race 测试通过而忽略 panic。上述耗时是测试运行输出而非性能基准。

### 3.4 复跑

```bash
GOFLAGS=-tags=libsqlite3 ./run-verified.sh
./upstream/run-upstream.sh /tmp/libredesk-research-checkout
```

使用系统 SQLite 需要开发库，或者不设置 GOFLAGS 使用驱动内置 SQLite。完整命令、环境、克隆固定提交方法和负对照解释见 README。原始日志、退出状态、源码调用索引、依赖校验值均随实验包交付。

## 4. 持久化队列与 Outbox 的差异

### 4.1 最小可靠写事务

业务写入 → 构造精确 before/after 和 version → 同事务 INSERT outbox → COMMIT。事务失败则二者都不存在。数据库提交成功但 HTTP 响应丢失时，客户端仍需 command idempotency key；生产不能仅靠 Outbox 去重解决请求重放。

独立持久队列只能保障成功入队之后的数据恢复；在业务提交和单独入队之间退出时仍丢失事件。Redis Streams、消息代理或 SQLite 独立任务队列都无法单凭 ACK 解决这个跨事务问题。可使用 Outbox Relay 投递到可靠消息代理，由接收端持久 Inbox 或幂等处理。规模不大时直接数据库轮询也可，不必引入 Redis。

### 4.2 调度、租约、同聚合顺序

- pending → leased → done；暂时错误回到 pending 并设置 available_at；不可重试或达到上限进入 dead。实际生产应增加 unknown 外部结果、取消请求、失败分类和人工处置。
- Claim 用短事务抢占，generation/lease_token 每次增加；旧持有者 ACK 和受保护的本地写入必须失败。外部 API 不认识此令牌，单凭租约无法阻止旧 worker 的外部行为。
- 同一 aggregate 只执行最早未完成版本，不同 aggregate 可并行。数据库版本由同事务更新。死信阻塞后续是此实验的显式策略；生产须有审计跳过、补偿或重放决策。
- PostgreSQL 可用 FOR UPDATE SKIP LOCKED 减少多个消费者争抢同一行，但这不是 FIFO 或 per-aggregate 顺序的充分条件。对每聚合使用游标/锁/唯一约束，并验证多进程抢占。
- 控制并发、背压、磁盘水位、队列年龄。无法持久受理时应向调用者返回失败，或者按预先定义的低价值类型丢弃并记录计数。不要静默丢关键事件。

### 4.3 动作是独立的可靠性单元

事件唯一不代表动作 exactly-once。对于本地数据库动作，用同事务提交 action execution 的唯一键和业务修改，并校验当前版本与 lease_token。对于外部动作，先记录持久意图，发送稳定 idempotency key，检查结果并记录状态。外部服务缺乏幂等和查询能力时，只能在超时后记为 unknown，并采用对账、人工处置或业务补偿。不能假定发送调用错误意味着没有发生副作用。

建议 key=(event_id, rule_id, rule_revision, action_index)。冻结规则版本及 payload 哈希。动作 A 完成、B 失败、C 是否继续由显式规则政策决定，不能将 first-match 与 all-success 混用。重放时跳过已经成功的动作。复杂跨资源动作采用 Saga，补偿同样幂等。禁止在外部调用过程中持有长数据库事务。

### 4.4 因果身份与循环控制

持久字段：event_id、aggregate_id、aggregate_version、event_type、actor_kind、actor_id、origin_rule_id、causation_id、correlation_id、depth、rule_revision。只抑制明确属于同一规则执行链的特定因果回流，不用共享 system actor ID 推断来源。避免全局吞掉自动分配、其他任务或人工事件。允许合法规则链时增加最大深度、重复边检测、幂等与事件预算。按语义区分 event-time 快照、processing-time 状态和 action-time CAS。

### 4.5 生命周期与可观测性

停止接受外部提交（关闭 ingress gate）→ 停止并 join ticker 和其他 producers → 在不持有 gate 锁的情况下 drain 或停止领取持久任务 → 有界等待 worker → 到期取消 context，未完成任务依租约重新领取。Channel 可作 wakeup hint，丢失 hint 不等于丢失持久事件；数据库轮询保证最终可见。

指标建议：accepted/rejected/dropped/suppressed_by_reason、queue_depth、oldest_pending_age、inflight、lease_expired、duplicate_action_prevented、attempts、DLQ、unknown、drain_duration、shutdown_timeout、event→start/finish latency；所有指标区分事件类型/动作类型，但不要用 event_id 作为高基数指标标签。日志/trace 放 event_id 和 causation_id。

## 5. ForgeLab 与 PAP 的架构建议

### ForgeLab

将该研究作为独立 Go 可靠性实验，不改远程仓库，也不改变既有 DBL 阶段门禁。建议加入独立实验注册项：指定固定版本、随机种子和输入事件序列；保存事件、状态版本、动作执行记录、故障注入点、测试日志、摘要与复跑脚本。实验分层：

- FL-R0：基线队列饱和、真实 Engine 与最小模型对照。
- FL-R1：并发版本与同聚合顺序，数据库事务边界的差异测试。
- FL-R2：取消、停止提交、排空、超时回收和任务恢复。
- FL-R3：Outbox Relay 的崩溃矩阵，租约 fencing、幂等接收端、重复及乱序。
- FL-R4：接入 go-sqldb 的数据库事务与 WAL 能力必须在数据库相应阶段验收之后推进；SQLite/PostgreSQL 是对照，不能代替 go-sqldb 的唯一事实来源。使用 ForgeLab 统一实验平台，不引入与现有 Unkernel-only、Local-first 方向冲突的运行时依赖。

固定断言：业务 commit 与 event 数量一致、未确认事件重启可恢复、重复动作只产生一个可验证 effect、同聚合顺序/版本不倒退、关机时无静默 loss、资源和 goroutine 被回收。故障矩阵用单独进程终止，而不是仅以返回 error 模拟机器退出。

### PAP

Agent 请求和调度触发区分 best-effort 通知与 durable workflow command。Agent run、step、tool call、approval 采用明确、持久状态机。将 workflow transition 和 outbox intent 同事务保存。工具调用使用 stable invocation ID、幂等能力声明、timeout/unknown/reconcile 状态；工具不支持幂等时禁止盲目重放。每个 run 内按 step 序列约束并发；不同 run 可并行。对用户取消持久化 cancellation requested，区分未开始、正在执行、已产生不可撤销副作用。保存 prompt/tool 版本、因果身份、审批和动作凭证。所有自动操作的执行日志应可重放验证，但不得未经授权重复外部副作用。

建议先做本地小范围验证，不将当前研究直接变成 PAP/ForgeLab 生产改造指令。保持独立 PR、原有 CI 验收方式。

## 6. 参考与边界

- [Go 语言规范：select、Channel 发送和关闭](https://go.dev/ref/spec)
- [AWS Transactional Outbox Pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html)
- [PostgreSQL SELECT：锁与 SKIP LOCKED](https://www.postgresql.org/docs/current/sql-select.html)
- 本研究没有 PostgreSQL 现场并发集成测试、网络分区/断电/多节点可用性测试，也没有计算真实部署的丢失概率或延迟。独立示例并非生产级可直接采用模块；完整诉求和测试细节见 README 与 results。
