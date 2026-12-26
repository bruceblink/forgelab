# ForgeLab CI 范围与执行策略

状态：2026-12-13 优化候选；本策略随对应 PR 与准确 main push CI 验收后生效，不预填未执行的结果。

## 目标和边界

保留 Local-first、Unkernel-only、Go 1.27.4、Node 24.22.3、pnpm 12.24.0、Python 3.14.11、固定 Chromium 和所有契约/真实 Guest/工作区/离线/静态制品门禁。GitHub Actions Linux 主机仅构建和运行浏览器测试，不是产品执行后端。CI 优化不等于 G6 退出或部署授权。

## 触发条件

- CI 与 Browser Runtime 自动触发：main push、目标 main 的 pull_request（GitHub 默认事件类型）。
- 两套工作流使用相同的精确 paths-ignore 清单：`README.md`、`DESIGN.md`、`DEVELOPMENT_PLAN.md`、`docs/design.md`、`docs/mvp.md`、`docs/skeleton.md`、`docs/diagrams/development-progress.png`、`docs/diagrams/development-progress.svg`、`docs/diagrams/runner-v2-target.png`、`docs/diagrams/runner-v2-target.svg`。
- 只有全部变更路径均属于上述清单才豁免自动运行。其他任何文件，包括新增未知路径、docs/audits、实验/研究源码、环境锁、工作流、测试、CHANGELOG.md、发布/部署规范，均触发完整门禁。不用 **/*.md 或 docs/** 排除可能被构建/测试读取的输入。
- 纯说明文档豁免不是技术验收；审查须核对全部变更路径和实际无技术/发布语义变更。必要时手动运行两套 workflow_dispatch。版本准备必须更新 CHANGELOG.md，必须有准确 main push 完整 CI，不得以手动运行或无作业状态替代。
- 同一 PR 的新运行取消已过时的 PR 运行；main push 和手动验收各用独立 run ID，不取消旧 main 的准确提交验收。禁止将取消/跳过当作成功。
- 当前仓库 main 未启用强制检查保护；不得据此启用无门禁自动合并。未来配置 required checks 时先处理路径过滤可能使检查 pending 的问题，不擅自改保护规则。

## 必需作业

普通技术/发布 PR 与准确 main push：CI 的 native-reference、web、contract-reference；Browser Runtime 的 browser，共四项。

Browser Runtime 只获取与构建一次完整已审核产品候选集合；独立 G6 双修订私有候选仍按独立来源证据构建，不能替代产品构建；保留完整制品集合验证、冻结环境检查、staged Web、Vite 构建、Chromium G1 向量、真实 G4 Guest、注册 Stage05 Guest、完整未过滤 Playwright suite（正/负向、取消、deadline、overflow、重跑及其他新增测试）、实际工作区、静态 inventory、完整 G5 离线及 Python HTTP 回归。任何步骤失败均阻塞，不把只跑 grep 子集当完整验收。保留原测试文件和执行配置。此前独立负向矩阵重复运行已包含在未过滤 suite 的子集，FORGELAB_NEGATIVE_CONTROL 仅用于选择是否留存私有 corpus，不改变产品行为；本次不再重复该子集或第二次构建。

PR 仍真实生成并验证全部静态文件，仅上传 forgelab-static-inventory-<SHA>，保留 7 天；main push/手动运行上传 forgelab-static-reference-<SHA>（web/dist 与 static-site-inventory.json），保留 7 天。仅准确 main push 完整制品具有 [Release 规范](release.md) 所需的候选资格。不得上传私有 corpus 或将 CI artifact 当生产部署。

## G6 固定核心清单候选

[核心文件清单与范围约定](core-inventory.md) 增加现有 contract-reference 作业中的实际字节、文件集合、Git mode 与变更范围检查。该步骤不替代其他验收，也不提前标记 CORE_FROZEN。准确 PR/合并 main 需要完整四项作业通过。普通实验、独立研究、纯文档范围不得混合；未经独立审核的核心清单重生成、修改旧证据、未分类路径或混合变更失败。GitHub 的实际保护配置不在本候选中变更。

## 实测基线与验收方法

准确旧主线 2146f17230366db38d7d7d5aed676533e24497a7：[CI](https://github.com/bruceblink/forgelab/actions/runs/49098625135)，[Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/49098625021)。五项实际 Job 执行时长（不含排队，非计费取整）：browser (0) 1636 秒、browser (1) 534 秒、contract-reference 231 秒、web 26 秒、native-reference 21 秒；合计 2448 秒。完整 Playwright 34/34 已包含旧负向 grep 子集 17/17；第二 Job 的重复构建 86 秒、Chromium 安装 24 秒、重复测试 385 秒。旧完整静态归档大小 106876014 bytes。按此基线删除重复 Job 的估算节省 534 秒（21.8%），其余开销不变时约 1914 秒；不是新 CI 实际耗时或计费承诺。

优化 PR 和其准确合并 main 必须复核全部四项作业、各适用步骤、实际 checkout Git Tree、原有四候选身份及后续新增候选完整身份、完整未过滤浏览器测试不低于既有 34 项（除非经独立审查的测试变更）、全部 Guest/离线/工作区/契约门禁；验证 PR inventory 与 main 完整制品分离。记录实际 Job 时长与 artifact 规模；检查文档清单与混合变更触发语义。只有实测通过才标记优化验收，不虚构节省结果。历史五项 CI 证据保持原样。
