# ForgeLab CHANGELOG

记录可核验的版本变更。采用 Semantic Versioning 版本号；正式 Tag 为 vMAJOR.MINOR.PATCH。尚未确定首个正式版本号，不能把 Unreleased、历史 Pages 部署或 CI artifact 当成已发布版本。流程见 [Release 规范](docs/release.md)。

## Unreleased

核查基线：2026-12-13，main [d66495d7a5d28dbf45436bb61d842c623bff3995](https://github.com/bruceblink/forgelab/commit/d66495d7a5d28dbf45436bb61d842c623bff3995)。[CI](https://github.com/bruceblink/forgelab/actions/runs/49082720237) / [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/49082720300) 全部五项作业通过。以下为已合并变更及验收范围，不是发布日期。

### Added

- G0–G3：冻结开发环境、统一 Runner Contract v2、严格 Manifest/Registry/制品和结构化结果校验、固定来源与完整 Module Builder（[PR #42](https://github.com/bruceblink/forgelab/pull/42)、[PR #43](https://github.com/bruceblink/forgelab/pull/43)、[PR #44](https://github.com/bruceblink/forgelab/pull/44)）。
- G4：统一 Web Host/Worker/Unkernel Guest 路径，完整 Go module 编译、链接、测试与实际工作区验收（[G4 退出回执](https://github.com/bruceblink/forgelab/pull/54#issuecomment-7625502081)）。
- G5.1：errgroup 授权编辑、真实 Guest、故障分析、重跑、保存和导出（[PR #55](https://github.com/bruceblink/forgelab/pull/55)）。
- G5.2：多实验制品集合、format 3 离线发行身份、独立工作区、固定多包实验注册与生命周期（[PR #56–#60 退出记录](DEVELOPMENT_PLAN.md#g5--完成首批真实验收)）。
- G5.3：固定 go-sqldb Stage 01 来源准入及正式产品注册，真实在线/离线 Guest 验收（[PR #61](https://github.com/bruceblink/forgelab/pull/61)、[PR #62](https://github.com/bruceblink/forgelab/pull/62)）。
- G5.4.1：Stage 05 私有源码准入及四候选构建；未注册为产品实验（[PR #63 准确主线回执](https://github.com/bruceblink/forgelab/pull/63#issuecomment-7662142974)）。
- G5.4.2：Stage 05 真实私有 Guest 五项验收、两次完整执行各 47 检查通过（[PR #64 准确主线回执](https://github.com/bruceblink/forgelab/pull/64#issuecomment-7666033286)）。
- G5.4.3：Stage 05 正式开发主线注册，四实验工作区、真实离线、故障恢复与准确主线 CI 验收通过（[PR #66 G5 退出回执](https://github.com/bruceblink/forgelab/pull/66#issuecomment-7668655191)）。

### Changed

- 联合 POST 注销迁移（候选）：正式 ForgeLab 地址 https://lab.likanug.top，Keystone 地址 https://dash.likanug.top；Keystone 仓库 fly.toml 来源配置与之匹配，不修改部署设置。客户端采用 credentials:include 的 JSON POST /forgelab/session/logout，严格校验确认，5 秒超时终止请求、拒绝重定向、任何失败不回退 GET；503 保持未确认注销及重试。新增 12 项客户端回归，认证专项 39/39、Web 84 通过/1 项缺少完整制品跳过、TypeScript、Chromium 159.0.8154.6 受控跨来源专项 2/2。模拟 HTTPS 同站点测试 Cookie 发送、503 保留、200 清除；无生产流量或凭据。Node 24.22.1 非冻结 24.22.3、pnpm 12.24.0，完整冻结远端门禁待验收。先验收并部署 Keystone 新 POST 接口，再按 ForgeLab 自身门禁迁移生产客户端，最后单独删除旧 GET；缺失 Referer 的旧客户端可能安全失败。未验收生产真实 Cookie、COOP/COEP 与并发刷新/注销，不改 Runner、合同、环境锁、依赖锁、CI 工作流或生产部署。

- 联合认证安全维护（PR #76 已合并）：Keystone Phoenix 联合认证维护（2026-12-14，候选）：服务端 [PR #57](https://github.com/bruceblink/keystone-phoenix/pull/57) 已合并至 ce9b09a18b0eff2b07bc498be93f9e65a7d2c7d0，[CI](https://github.com/bruceblink/keystone-phoenix/actions/runs/49223748943) 测试及 Fly.io 部署成功。ForgeLab 消费端仅在桥接和新鲜 REST 能力校验成功后发布认证状态；503、403、401、超时及非法响应清除令牌、角色和权益，区分不可用与正常退出；绑定消息来源窗口与请求代次，禁止迟到响应恢复旧权限。令牌到期清理、管理员视图退出及重试状态已接入。恢复工作区实际认证专项 27/27、Web 72 通过/1 项缺少产品制品而跳过、TypeScript 通过、真实 Chromium 159.0.8154.6 模拟 HTTPS 跨来源回归 1/1。Node 24.22.1 非冻结 24.22.3，完整远端 PR 门禁通过：73 项带制品 Web、35 项浏览器；不等于生产双站点登录、Cookie 或跨站部署验收。未改 Runner、合同、Go/Unkernel 冻结环境、依赖锁及部署配置。

- 当前执行后端只使用 Unkernel；冻结 Go 1.27.4 ARM64、Node 24.22.3、pnpm 12.24.0、正式 CI Python 3.14.11，版本与摘要以 [环境锁](runner/platform-environment.lock.json) 为准。
- 静态构建统一到 scripts/build-browser-assets.sh；已验收主线 Registry 四项。旧 Pages 构建配置仍需迁移。

### Release blockers / known limitations

- G5 已技术退出；G6 CORE_FROZEN 尚未完成。G6.1 的声明式注册与展示元数据候选正在验收，尚未计入已合并变更。
- Cloudflare 生产仍是历史提交，远端旧构建命令未迁移；真实受保护预览、线上鉴权、生产版本身份与部署授权待核验。不开启生产离线模式。
- 正式签名/证明与不可变 Release 制品交付尚未配置或验收；不宣称已签名。对应源码及许可风险按 [负责人决议](docs/audits/g2-owner-license-policy-20261209.md) 记录。
- TCP/QUIC 600 次正式 Guest 实验、DBR-02 及未注册数据库阶段不属于已发布功能。

## Published versions

截至上述基线，未发现 ForgeLab 正式 Tag 或 GitHub Release。首个版本准备 PR 选择明确版本号后，将本节对应范围转入版本标题并保留未发布后续变更；以准确 Tag、CI、制品、签名和 Release 验收记录确认实际发布日期。禁止为历史开发快照补造发布记录。
