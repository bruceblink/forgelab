# Cloudflare 静态托管

## 当前状态（2026-11-30）

ForgeLab 使用现有 Cloudflare Pages Git 集成项目 `forgelab`，不引入计算实例或 Functions。生产自动部署分支为 `main`；生产地址 https://lab.likanug.top 对应提交 `a1d1d08d7c289453b82a6b9221b1c86a330bd35c`，部署 ID `3870fbfe-dd72-4e53-8159-82b69072b085`。2026-11-30 05:27:57 UTC 部署成功。真实在线 Chromium 验证了 COOP/COEP、crossOriginIsolated、JSPI、Wasm MIME 和 Go 1.27.4 Guest 五项验收（14.488 s，退出码 0）。生产没有注册离线 Service Worker。

Pages 默认域 `forgelab-11q.pages.dev` 和通配预览域 `*.forgelab-11q.pages.dev` 均由 Cloudflare Access 拒绝所有访问。此前文档中的开放预览描述已失效。预览自动部署关闭，手动预览构建只允许既有 `preview/initial` 分支。F3.4 成功的受保护预览：提交 `c3d31fb`，部署 ID `1c6908a2-9303-47ae-b22f-8028993da618`，41 个构建文件，2026-11-30 05:46:35 UTC 成功。固定 URL https://1c6908a2.forgelab-11q.pages.dev 与分支 URL https://preview-initial.forgelab-11q.pages.dev 均返回 Access 登录重定向，真实预览浏览器验收未通过。F3.5 提交 `819e455` 的 GitHub CI 通过，但其自动产生的预览记录仍为 queued/idle，不等于新部署成功。F3.6 仅为隔离分发候选，不部署。

## 构建与交付

历史生产项目已保存如下旧构建命令（pnpm 12.24.0 修复已实际验证）；仅作历史记录，不可用于 G4 新版：

```sh
(test "$CF_PAGES_BRANCH" = "main" || test "$CF_PAGES_BRANCH" = "preview/initial") \
&& bash scripts/build-browser-assets.sh \
&& bash scripts/build-go-lab.sh \
&& corepack pnpm@12.24.0 --dir web install --frozen-lockfile \
&& corepack pnpm@12.24.0 --dir web run build \
&& node scripts/verify-static-site.mjs web/dist > /tmp/forgelab-inventory.json
```

环境固定 Node 24.22.3、Go 1.27.4、SKIP_DEPENDENCY_INSTALL=1，输出目录 `web/dist`。Unkernel 固定 `v0.3.0-261129-61519ce`。正向 Browser Runtime CI artifact 包含 dist 与逐文件 SHA-256 inventory；负向矩阵不生成发布包。CI artifact 不是部署。F3.4 的草稿代码只在 CF_PAGES=1、CF_PAGES_BRANCH=preview/initial 时生成离线 dist；main 无操作。F3.5 生成浏览器许可证声明。F3.6 仅生成独立源码候选，不将其加入任何静态目录或缓存。

### G4 本地参考构建与 G5.2 离线清单迁移（2026-12-12）

新版的唯一构建入口是 `bash scripts/build-browser-assets.sh`；随后执行固定 pnpm 12.24.0 的 `install --frozen-lockfile` 和 `run build`，构建过程自动验证新 dist。所需构建解释器固定 Python 3.14.11。G5.2 候选将静态 inventory 和离线 Manifest 迁移为 format 3，使用 runners 集合绑定实际 Runner Contract v2 的全部审核身份、Manifest、完整 Bundle、SDK、Worker 与 notices；本次正式构建候选原子注册 errgroup 与独立固定多包样例，实际双实验静态和离线 Guest 本地验收已通过；仍需完整 PR 和准确主线 CI，不代表实际部署。旧预编译构建脚本不再存在于候选实现中。负向测试通过真实请求、制品或授权源码编辑注入故障，不生成替代运行后端。

此处仅更新本地参考构建规范，不代表 Cloudflare 项目的远端构建命令、生产分支或 Access 配置已修改。现有线上旧构建保持其历史版本。所有新增提交保持 [CF-Pages-Skip]；生产/预览构建配置迁移须在实际发布前另行授权和核验。

## 发布门槛与回滚

- 确认提交、正向测试和最终 inventory 对应同一构建，禁止负向资源、源码候选分块与内部审计目录误入运行包。
- 公共生产站点已经在线，但完整对应源码与许可证审核仍开放。此状态不是合规确认；不得扩大公开分发或启用生产离线模式。参见 [源码分发](source-distribution.md)。
- 实际受保护预览须经合法 Access 会话验证 HTTPS、COOP/COEP、Wasm MIME、crossOriginIsolated、JSPI、断网重启、更新失败、回退及权限边界。当前 Access 拒绝所有，不能绕过。
- 生产登录使用 Keystone Phoenix https://dash.likanug.top session bridge；实际登录、注销、权益刷新和撤销仍待验收。
- 保留上一经验证生产部署与 inventory，候选失败不切换生产。历史 Pages 部署不是永久存储：官方保留规则为 30 天，例外为最近 100 个部署及当前生产部署。长期源码交付必须单独设计。
- Pages 单文件上限 25 MiB。源码候选选用 24 MiB 分块；其完整归档未公开分发，未创建 R2 或付费资源，不修改域名、Access 策略或仓库可见性。

参考：[Pages 静态资源限制](https://developers.cloudflare.com/pages/platform/limits/)、[Headers](https://developers.cloudflare.com/pages/configuration/headers/)、[Serving Pages](https://developers.cloudflare.com/pages/configuration/serving-pages/)。


F3.6 PR head 1940e99 passed both GitHub workflows. F3.7 rechecked the current production deployment a1d1d08 and existing deny-everyone Pages Access policies; no change was made. Direct production downloads of unkernel.wasm, virgl.wasm and kwvk-naga.wasm match the pinned upstream bytes. F3.7's source release preflight remains BLOCKED. No approved source delivery location or recipient test exists; see [source release gate](source-release-gate.md).


Public GitHub visibility update: the owner made ForgeLab public and anonymous clone at the exact production commit passed. This does not alter the Cloudflare production domain or deny-everyone Pages Access policies, and does not enable offline mode. The separate corresponding-source package and release approval remain outstanding. F3.7 remote Browser Runtime run 46370442614 failed at the multi-tab Worker observation race; the test-only follow-up passed isolated full HTTP and HTTPS regressions; new CI verification remains pending.

## 统一契约迁移（2026-12-03）

本次读取 Pages 项目状态：生产分支 main，production_deployments_enabled=true，预览自动部署关闭（preview_deployment_setting=none），路径包含 `*`；canonical_deployment 绑定 `cc847de971aa71961d764e050a98b64830fab1a4`（ID `e5b3c3ee-b133-40f6-bb77-f493650ec8c7`）。以上旧状态记录保留为历史证据。纯文档 PR 使用 Cloudflare 官方 `[CF-Pages-Skip]` 提交前缀，不跳过 GitHub CI，不修改项目配置。新版 [统一 Runner Contract](../runner/contract/contract.md) 仅为设计基线；不得在完整 Module、离线、权限及源码分发门禁通过前部署。旧构建命令为历史记录；G4 参考构建见上文，未修改远端配置。

## 发布操作手册补充：2026-12-13 只读核查

此节为现行部署约束；上文部署 ID、旧构建和历史验收记录继续保留。通过 Cloudflare Pages 项目 GET 实际核查：项目 forgelab、GitHub 集成，生产分支 main，production_deployments_enabled=true，预览自动部署关闭（preview_deployment_setting=none），输出目录 web/dist。生产域名 lab.likanug.top，默认域 forgelab-11q.pages.dev。canonical_deployment 为 30ea32e6-f8d3-4230-a4df-3407f87a2631，commit 935483de34016424a6efdf7d4073358550ab4c15，deploy 阶段 success（2026-12-06 13:17:15 UTC）。这是控制平面返回的部署记录，不是本轮实时浏览器、Access 或鉴权验收。

**阻塞：** 远端 build_command 仍包含已从现行主线移除的 scripts/build-go-lab.sh。不得直接部署新 main 或依赖历史构建命令。此次不改 Pages、DNS、Access、自动部署开关，不启用生产离线，也不创建计费资源。所有非部署提交使用 [CF-Pages-Skip]，该标记不跳过 GitHub CI。

### 现行参考构建（非部署命令）

在可信构建主机、精确候选提交、冻结环境下执行。用户程序仍只在 Unkernel Guest 运行。

```sh
python3 scripts/check-platform-environment.py --profile review
bash scripts/build-browser-assets.sh
corepack pnpm@12.24.0 --dir web install --frozen-lockfile
corepack pnpm@12.24.0 --dir web run build
node scripts/verify-static-site.mjs web/dist > static-site-inventory.json
````

以上仅生成本地正向静态候选；必须同时满足 [环境锁](platform-environment.md) 和 [Release 规范](release.md) 的完整 Browser Runtime（一次完整未过滤浏览器 suite 覆盖正/负向和生命周期，并执行真实 Guest、工作区、完整离线）。准确 main push CI 制品为 forgelab-static-reference-<完整提交 SHA>，包含 web/dist 与 static-site-inventory.json，保留 7 天；PR 仅保留 inventory，手动 CI 不作为发布资格。CI 制品不是正式 Release，也不是部署。正式发布前保存并验证归档字节、inventory 和 SHA-256，不能使用过期制品或负向矩阵输出。

### 授权发布与部署顺序

1. 完成 G5/G6 与版本准备 PR；合并后核验准确 main SHA 的全部 push CI 和正向制品。按 Release 规范创建 Tag、核验签名/证明及 GitHub Release。发布权限不自动等于部署授权。
2. 部署前只读核对 Pages 的生产分支、当前部署 ID/提交、实际构建命令、冻结版本、输出目录、Access、预览策略及登录/权益边界。经授权迁移到现行构建入口，删除旧脚本调用；不得调整安全策略以规避预览验收。保留上一验证成功的生产部署、对应 inventory 和可恢复制品。
3. 使用合法 Access 会话在隔离受保护预览验证与 Tag 对应的静态候选。核验 HTTPS、COOP/COEP、crossOriginIsolated、JSPI、Wasm MIME、真实 Unkernel Guest、登录/注销、权益刷新及撤销、断网及版本隔离；不将本地环回 HTTP 结果当作真实 Pages 结果。预览不可访问则保持 BLOCKED，不绕过 Access。
4. 经明确授权后将同一已验证制品交付生产；若由 Git 集成重建，核对部署绑定的完整 commit 与 Tag 一致，并逐文件比较生成的 inventory/digest；不一致不得宣布成功。生产 smoke 必须重复关键预览验收并记录实际部署 ID、URL、提交、制品摘要、时间和结果。生产离线单独授权，默认不启用。
5. 任一生产验收失败，停止扩大发布并回退到已核验的上一部署；保留失败日志和前后部署 ID。若旧部署不可用，用已保留的对应制品恢复并重新实测。不得移动或覆盖正式 Tag，也不得把回滚描述为删除已发布版本。公开分发的许可和对应源码风险按现行负责人政策记录，历史阻塞保留为历史证据；真实技术完整性、访问控制、授权门禁不变。


### 产品源码索引（G6 增量）

可信资产安装器同时生成 web/public/opensource.txt；该文件不再是手工维护的跟踪文件。构建/预览必须先生成审核产品资产。索引由已审核实验、Runner notices、冻结环境与 Unkernel 来源证据确定，静态校验要求文本完整字节、Registry 和真实制品身份一致。索引变化属于分发字节变化，必须重新计算静态 inventory 和离线身份，不复用历史 release 证据。来源索引不构成法律合规、完整对应源码或部署授权。
