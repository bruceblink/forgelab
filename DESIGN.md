# ForgeLab Product Frontend VNext

状态：新的产品化前端设计目标，2026-12-26。用户要求彻底重写前端设计，使 ForgeLab 成为完整、SaaS 风格的产品，而非实验网页或旧 UI 换皮。此文件定义产品与交互；执行顺序和验收状态由 [唯一开发计划](DEVELOPMENT_PLAN.md) 维护，Runner 语义由 [统一 Runner Contract](runner/contract/contract.md) 决定。

## 1. 产品定位

ForgeLab 是面向系统工程师、后端工程师、基础设施开发者和进阶技术学习者的浏览器原生实验与验证工作台。用户能够发现系统工程实验，理解核心机制，阅读和编辑已授权 Go 源码，在真实 Unkernel Guest 内执行完整 module，并以结构化验收证据、可复跑结果和清晰的实验进度形成研究闭环。

SaaS 风格描述的是产品完成度、现代信息架构、可信交互和视觉语言；不是将 Local-first 变为在线执行服务。保持 Guest 本地免费实验、Unkernel-only、独立静态部署与既有可选身份服务。不引入多租户远程任务、容器服务、付费能力、云端数据库、任意用户代码执行或未经授权的数据同步。任何未来商业化能力另行进行产品、安全和服务端权限决策。

## 2. 当前实现审计与重写边界

源码基线 [0759bc7d02641dc25d7ca6137971ae07a966f2d3](https://github.com/bruceblink/forgelab/tree/0759bc7d02641dc25d7ca6137971ae07a966f2d3)。只读源码审计，未运行新前端：

- [web/src/main.ts](https://github.com/bruceblink/forgelab/blob/0759bc7d02641dc25d7ca6137971ae07a966f2d3/web/src/main.ts) 625 行，包含页面 HTML、选择路由、IndexedDB 与导入导出、运行生命周期、鉴权、事件和渲染；[style.css](https://github.com/bruceblink/forgelab/blob/0759bc7d02641dc25d7ca6137971ae07a966f2d3/web/src/style.css) 387 行。页面主要采用个人、管理、调试三种画面，单文档固定一个 experiment/revision，切换先保存再重载。旧静态 trace-graph 由预设条形构成，不证明真实 Guest 事件。
- [product.mjs](https://github.com/bruceblink/forgelab/blob/0759bc7d02641dc25d7ca6137971ae07a966f2d3/web/src/runtime/product.mjs) 已提供唯一生成 Registry、AssetCatalog、WorkspaceSelection、Supervisor 和 Worker 实际接线。新前端不能重复实现执行协议、另编测试 runner、用宿主替代 Guest 或从界面授予成功。
- [workspace-selection.mjs](https://github.com/bruceblink/forgelab/blob/0759bc7d02641dc25d7ca6137971ae07a966f2d3/web/src/runtime/workspace-selection.mjs)、[supervisor.mjs](https://github.com/bruceblink/forgelab/blob/0759bc7d02641dc25d7ca6137971ae07a966f2d3/web/src/runtime/supervisor.mjs)、[verified-guest.mjs](https://github.com/bruceblink/forgelab/blob/0759bc7d02641dc25d7ca6137971ae07a966f2d3/web/src/runtime/verified-guest.mjs) 定义实际选择、授权、执行、结果校验和生命周期。新视图只消费已验证事实。
- [auth.ts](https://github.com/bruceblink/forgelab/blob/0759bc7d02641dc25d7ca6137971ae07a966f2d3/web/src/auth.ts) 使用现有 Keystone 身份桥接及可选 Auth0，静态 UI 门控不是服务端授权。不得在新界面伪造管理员角色、付费权益、可信远端结果或生产登录验收。
- G6 仍未冻结。当前 [PR #81](https://github.com/bruceblink/forgelab/pull/81) 是独立双版本私有 Guest 实验，不是新产品 UI 或新实验注册。正式 UI 重写不得改动该候选和正在验收的核心。

保留实际运行时、现有静态发布版本、现有数据与可复核旧视图证据。界面结构、布局、导航、视觉令牌和组件可以彻底重新设计，不以旧 CSS、旧参考图或旧模板为约束。新前端先作为同一仓库隔离候选项目（候选路径 `web-next/`，具体框架和分包在 F1 评估决定），不创建新远端仓库，不改变现有 Pages 生产入口。

## 3. 产品信息架构

### Workspace Home（主页）

帮助用户立即恢复研究。主操作为打开最近实验、浏览实验目录、查看本机上次运行和离线可用状态。显示真实可验证的本机进度、运行结果、最近保存草稿；没有记录显示空状态，不伪造数字、研究排名、在线人数或成功率。

### Experiment Catalog（实验目录）

可搜索、筛选、收藏和按学习路线浏览实验。目录按 concurrency、database/storage、performance、network 等领域和前置知识组织。活动/待准入/研究原型严格区分，Runner 仅能启动已在实际 Registry 注册且已授予的实验版本。目录卡包含标题、目标、难度或预计学习时间（如有明确文档标记为估计）、版本、前置、可编辑范围、缓存状态及官方验收来源。实验列表由审核声明衍生，不写死四项或误将研究候选列为可运行。

### Experiment Workspace（实验工作区）

以一页闭环完成学习、编辑、运行和验证。上方保持明确实验及版本、草稿保存状态、参数预算和运行/停止。左侧实验说明、步骤和文件树；中央编辑区支持已授权文件、测试/只读源、starter/solution 区分；右侧可折叠运行检查、结果概要与事实详情；底部日志与任务状态。小窗口采用可访问的标签式折叠，不遮挡 Run/Stop。切换实验、版本、导入和 reset 必须遵守实际身份、权限和待保存草稿隔离；不能将不同实验或 revision 的结果混用。多文件编辑、保存和 import/export 以当前 Runner/存储合同实际支持范围为准，未支持先保留禁用解释，不通过 UI 假装支持。

### Runs & Evidence（运行与证据）

本地运行历史、终态和精确 run/experiment/revision/module/manifest/artifact 身份，结果可展开到 check、Guest 阶段、已验证证据和有界日志。点击已完成运行打开证据；筛选通过/失败/取消/超时、按时间和实验查找；对同一版本的运行允许有据比较，不把不同硬件、输入、版本的时延作同质排名。无数据缺口明确“未知/未采集”，没有真实轨迹则不渲染假 trace，不以进度百分比推断执行阶段。导出原始可读证据与来源摘要，不称为服务器认证，不输出未经授权数据。

### Environment & System（环境与系统）

提供独立、清晰的环境准备和故障诊断：浏览器特性、COOP/COEP、SharedArrayBuffer、固定 Unkernel/Go 版本、平台预算、资源验证、缓存发行身份和相应帮助。故障原因和下一步可操作；没有证据时不显示虚假绿色。离线已准备和需要联网获取分开，保留真实离线边界。用户可查看并显式管理本机草稿/历史/缓存，删除或迁移只授权对应范围，不能用改 UI 的方式自动删 IndexedDB。

### Account & Access / Administrator（账户与管理）

个人偏好、主题、语言、可选登录状态、本机数据说明，以及可验证的权益与账号访问。有权限才显示 Administrator；它是目录/来源、发行清单、安全与许可检查、真实 capability 的管理视图，不伪称提供服务器写操作、角色配置或收费管理。未配置身份服务依旧可以使用公开本地实验。真实登录、刷新、注销、权限拒绝由现有桥接合同及生产安全验收验证；不将管理员 UI 当可信权限边界。

帮助中心、失败排障、来源/许可证与运行原理与上述流程连接，不另造营销页替代实际产品工作区。

## 4. SaaS 风格设计系统及体验原则

- 新视觉以专业、现代、紧凑清晰的产品界面为目标。完整框架为侧栏、全局实验搜索、主工作区、上下文工具栏、可读数据行、状态与辅助面板；默认浅色和可选深色候选都需独立设计。不延用旧石墨色/固定卡片布局为硬约束。
- 清晰设计令牌：背景、面板、线框、主操作、反馈状态、字重与数据字号、间隔与密度、焦点与图标。代码、摘要、日志采用易读等宽字体，其他使用一致界面字体。视觉强调由关键操作和真实状态产生，避免装饰堆叠。
- 统一组件：导航、选择器、命令搜索、按钮、输入、资源列表、实验卡、步骤、编辑区、状态 badge、日志、数据表、错误/空状态、提示、确认与信息面板。统一语义与键盘操作；语义 HTML、焦点可见、弹窗归还焦点、错误解释、长日志不溢出、减少动画；窄屏按任务优先级重排而非缩小至不可读。
- VNext 高保真原型须覆盖主页、实验目录、一个工作区和一次证据查询五种状态（空白/加载/执行/通过/失败或取消），提供明暗主题方向和实际窄宽布局。原型合成数据明确标注，用户先评审视觉、布局和工作流，不合并为默认产品入口。
- 页面/组件不是功能完成证据。设计、合成演示、真实浏览器可用性、真实 Guest/持久化、真实发布必须分别验收。

## 5. 交互与前端架构边界

前端应有独立的表示层、可用性状态、类型化的 UI-to-runtime 接口、视图模型、查询/路由、存储适配和授权显示，不重写单一运行核心。

- Registry/manifest/asset catalog 只通过已有产品 wiring；构建时验证 source、许可及分发，不从任意 URL 动态加载未授权执行制品。
- 前端使用明确的 idle/initializing/recovering/queued/running/terminal 状态及真实 Runner event；UI 不另造 accepted，正常/取消/超时依据唯一 Supervisor 终态。日志、结果、证据和阶段有界，未知拒绝映射为成功。Run/Stop 重复点击、切换、重载、旧事件、Worker close、存储失败要有确定行为。
- 工作区按实验 manifest digest 与 revision 隔离；界面列表/搜索只是视图。保留旧内容可读取、新授权范围验证后显式迁移。存储适配先验证现行 IndexedDB 结构和历史读回，使用可回退的版本化 schema；不在两前端并存时双写真实数据。
- 生产登录与权益仍由现有服务端能力证明。浏览器不保存隐私令牌或缓存 auth/entitlement。未授权管理和付费入口应拒绝，而非仅隐藏按钮。
- F1 评估前端框架、路由、状态、代码编辑组件；以可维护性、包体、离线静态部署、浏览器兼容、响应式无障碍与真实 Runner 集成为评价标准。使用明确固定依赖版本及相同测试数据，不能预设引入重型运行时或最新库。核心 Go/Unkernel/契约/Builder/Registry/Worker 依赖锁不变；新增 UI 依赖单独锁定和审核。
- 候选应先运行静态/合成原型及适配合同，再在独立有访问边界的预览接入实际 Registry 和 Supervisor；既有 `web/dist` 与 Cloudflare Pages 配置保持不变。迁移时实际核定核心文件摘要变化、建立新 UI 发行身份、离线缓存版本与静态制品清单；真实完整 CI/Guest/授权/离线/发布门禁重新验收后才可切换默认。

## 6. 验收要求

- 视觉：真实 1440/1280/768/390 视口及明暗主题、200% 文本缩放；首屏可发现主要操作、无根横向溢出、键盘导航、焦点归还、长名和错误，不能仅固定像素快照。目标操作可见反馈及对比度按实际测量，Core Web Vitals 与实际主线程任务、资源/代码拆分、包体不退化；候选目标非当前测量事实。
- 业务：实验目录只显示正确可操作身份；授权编辑、运行/取消、切换、不重复、错误恢复、数据库失败/刷新、导出导入和工件/历史对账；四个现有已准入实验均保持真实正/反向行为。所有未支持能力注明不适用。
- 运行时：使用既有 G4/G5/G6 真实 Guest、契约、来源与版本隔离检查；新 UI 不降低业务门禁、不把伪造或模拟结果当真实运行。原始证据包括准确 SHA/Tree、环境、操作、时间和结果。
- 发布：现行静态发布与实际受限预览分开；验证实际制品、license/source、COOP/COEP、Service Worker、真实离线、登录/刷新/登出及权限负例。全量通过、回归与用户批准后再切换。无权或环境缺失写明未验收。

历史原 UI 设计和样式可回读 [固定旧设计版本](https://github.com/bruceblink/forgelab/blob/0759bc7d02641dc25d7ca6137971ae07a966f2d3/DESIGN.md) 作为现有产品回归证据，不是 VNext 强制参考。
