# ForgeLab Release 规范

状态：发布治理基线，2026-12-13。适用 ForgeLab 正式版本；不是已执行的发布记录，也不是对 GitHub 保护规则已经启用的声明。

## 1. 版本与权威来源

使用 Semantic Versioning，正式 Tag 为 vMAJOR.MINOR.PATCH。首个版本号由版本准备 PR 明确选择，不由开发阶段或日期自动推断。若候选使用预发布版本号，应标记 prerelease，不作为正式版。保持 [README](../README.md)、[CHANGELOG](../CHANGELOG.md)、[唯一开发计划](../DEVELOPMENT_PLAN.md)、[部署手册](cloudflare.md)、冻结环境及已有产品版本字段一致。web/package.json 当前为私有包、无产品 version；首次版本准备时确定产品版本唯一记录位置，避免另造多个版本权威。Runner Contract v2、Go、Unkernel 版本、离线 Manifest format 和产品版本分别管理，不混用。

ForgeLab 现行交付仅为静态 Web 资源，用户代码只在 Unkernel Guest 运行。Cloudflare Pages、GitHub Release、CI artifact 为三类不同交付记录。没有 OCI 镜像，不创建容器发布链路，不把 Wasm 或 ZIP 称为容器镜像。

## 2. 发布状态与不可跳过的门禁

- PREPARING：完成 G5/G6 技术退出（首个正式版本），后续版本满足冻结核心和实验准入规则；确定发布范围、版本号、兼容性、变更日志、部署与回滚条件，记录未完成项及许可风险。明确发布授权；排除同一版本的竞争发布者。创建独立版本准备 PR，非部署提交使用 [CF-Pages-Skip]，不得跳过 GitHub CI。
- CI_VERIFIED：独立审阅版本准备 PR（必须包含 CHANGELOG.md 的版本记录更新，不适用纯说明文档路径豁免）；所有必需 PR jobs 成功后按 Rebase and Merge 合并。重新获取实际 main 的完整 SHA 与 Git Tree，在该准确 SHA 的 push 事件上核验 CI 与 Browser Runtime 两套工作流及全部必需 jobs 成功。当前 CI 优化候选的四项门禁为 native-reference、web、contract-reference、browser；browser 必须实际执行完整未过滤的产品浏览器测试（含正向、负向与生命周期）、真实 Guest、工作区、完整 HTTP 离线及静态制品校验，不得以手工或子集替代。优化合并前适用历史五项作业基线；若流程新增门禁，必须同时满足。pending、skipped、cancelled、neutral、failure、缺失作业、其他提交或仅手工运行均不能代替。证据记录 run ID/URL、head SHA、attempt、job 名称、结果；核验完整静态制品确实来自这一 main push run，验证静态 inventory、Runner 身份、源码/依赖和实际测试证据。若 main 或候选内容发生变化，重新验收选定提交；不得引用 PR synthetic merge SHA 或历史绿色 CI 代替准确 main 验收。
- TAGGED：核对远端同名 Tag、Release 和并行发布活动不存在，且选定 SHA 与准备版本一致、发布授权仍有效；使用专用发布身份创建并推送指向该已验证 commit 的签名 annotated Tag。不得通过创建 Release 自动生成未经检查的 Tag。使用签名信任策略验证 Tag 签名和解引用 commit（而不只检查 Tag 对象 SHA）。Tag 不可强推、移动、覆盖或删除重建。签名身份或信任材料未配置则 BLOCKED；不得用 unsigned Tag 或伪造验证结果替代。可在创建 Tag 前核对候选制品与签名能力；Tag 不代表发布成功。
- ASSETS_VERIFIED：只选准确 SHA 的 main push Browser Runtime 完整制品；PR inventory 和手动运行制品不作为正式发布输入。独立核对 artifact ID、归档 SHA-256、inventory 与每个实际文件的摘要、大小和闭包，拒绝负向输出、私有审计数据、未批准的源码候选或密钥。按确定的发布制品格式整理版本化静态归档、inventory、SHA256SUMS、签名材料、构建来源证明和版本说明。重新验证最终归档（若重新打包须逐文件一致并对最终字节签名）；将签名及 provenance 绑定仓库、完整提交 SHA、构建工作流和制品 SHA-256。不得用 digest 代替签名。
- RELEASED：以已存在、已验签 Tag 创建 GitHub draft Release；上传且重新下载验证最终附件、checksum、签名、provenance 和 Tag/提交绑定。核对标题、版本、说明、资产列表及下载权限；真实通过后发布，重新从消费者视角核验正式 Release、Tag、附件和签名。保留 Release URL、ID、版本、发布时间与验证记录；任何失败保持 draft 或记录发布事故并停止扩大发布，不移动 Tag。自动生成的 GitHub 源码压缩包不自动等同已验签运行制品或完整对应源码。
- DEPLOYED：只有独立部署授权、受保护预览与真实验收通过后，才按 [部署手册](cloudflare.md) 交付生产。记录 Pages deploy ID、URL、时间、完整 commit、制品 inventory/digest 与 smoke。GitHub Release 成功不表示 Pages 已部署，Pages 控制平面 success 也不表示业务与 Guest 验收通过。

任一状态缺失必要证据即 BLOCKED；记录失败原因、责任范围、重试条件和证据。仅允许按相同不可变身份补齐未发布附件和证据；已公开版本的内容修复使用新版本并重新走全流程，不静默替换旧版本。许可来源和对应源码法律风险按 [负责人现行政策](audits/g2-owner-license-policy-20261209.md) 如实记录，不引入额外内部法律审批门禁；技术完整性、访问控制、发布/部署授权不变。

## 3. 签名、来源证明与制品验收

版本准备时确定并记录受信任的 Tag 签名公钥/身份和制品签名方案。允许经审核的 Sigstore/Cosign 或等价签名机制；须验证实际签名、明确受信任签名者/证书 issuer、工作流身份与被签摘要。不得以仅有 GitHub Verified 图标、SHA-256 文件或 CI success 替代对最终制品的验证。构建 provenance 应将准确 SHA 与可下载制品摘要绑定，可使用 GitHub artifact attestations 或等价方案；记录实际验签工具、版本、命令、预期身份与结果。私钥不进仓库、日志或 Release 附件。未落实签名权限和信任策略前保持 BLOCKED。

Browser Runtime 的 main push 和手动运行完整 artifact 名为 forgelab-static-reference-<完整 SHA>，包含 web/dist 和 static-site-inventory.json；保留期 7 天。PR 仅归档 forgelab-static-inventory-<完整 SHA>（静态 inventory），其真实构建及校验仍照常执行。正式发布只采用准确 main push 完整 artifact。CI artifact 用于候选验收，不是长期发布存储。用 node scripts/verify-static-site.mjs web/dist 重新验证实际静态目录与 inventory；核查来源、闭包和记录身份，不使用负向构建。最终 Release 附件名称、SHA256SUMS、签名和来源证明应与实际版本/归档字节一致，完整归档及核验日志长期留存。是否公开对应源码及具体交付方式遵循现行政策和授权，不能把历史部分源码包当成现行版本证据。

当前 OCI 镜像验收为 N/A。若未来经授权增加镜像，候选与正式镜像必须以不可变 OCI digest（包含必要平台 manifest）为准，而非可变 tag；核对构建 commit、registry digest、SBOM、provenance、Cosign 或等价签名和受信任身份，并使用该 digest 完成实际 smoke。正式镜像的每个发布 digest 必须与经验证候选一致；失败禁止标记已发布。不得因镜像条款引入新的执行后端。

## 4. 可复核发布记录

每个版本保留一份发布验收记录（建议 docs/audits/release-<version>.md 或等价稳定审计位置）。记录：版本/范围、准备 PR、准确 main SHA/Tree、全部必需 jobs 及 run URLs、artifact ID、inventory/归档 SHA-256、Tag 对象和解引用 SHA、Tag 签名与制品签名/来源证明核验、Release ID/URL/附件复验、镜像 digest 或 N/A、部署 ID/URL 或 NOT_DEPLOYED、回滚基线、未完成项与责任。版本准备提交不能预填未来的 CI ID、Tag 签名或发布时间；实际结果从发布流程外部追加至审计记录，避免为了修改审计结果移动 Tag 或让已验证制品失去原始提交绑定。

## 5. 当前状态与技术落实

2026-12-13 核查：准确 main d605b6185a4e6de7d369f7b7f68ecc0c11bc9e49 的 [CI](https://github.com/bruceblink/forgelab/actions/runs/48983080898) 和 [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/48983080897) 五项作业通过。此为开发基线，不是版本准备提交。正向 artifact ID 16620603809，GitHub 元数据报告归档 digest sha256:4cadbb2b545391710f6fef0d97689f8c86cfde616d0f746a7d7f38e7ab372e2f；未下载独立复核，不能称为制品验收。仓库未发现正式 Tag 或 GitHub Release；未发现已配置的发布 workflow。GitHub 查询显示 main protected=false、仓库 rulesets 列表为空；文档规则当前仅为操作流程，不是服务端强制阻止绕过的保证。G6 应落实并测试准确 CI 校验、受控 Tag/Release 创建权限与必要保护规则；不得无授权改保护配置。

G5.4/G6、签名信任与发布机制、Pages 构建迁移及实际部署验收仍是相关发布阻塞；不在本治理文档 PR 中创建 Tag、上传资产、变更发布设置或部署。当前主线仍按唯一开发计划推进。
