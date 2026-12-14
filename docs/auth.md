# ForgeLab 鉴权设计

ForgeLab 的页面运行在 Cloudflare Pages，主域为 `https://lab.likanug.top`。Guest 页面和公开本地实验保持开放。生产登录使用 Keystone Phoenix 的现有会话和权限体系，Auth0 SPA JS 作为可选回退入口。未配置身份服务时，页面保持 Guest 本地模式，便于继续开发和本地实验。

## 角色模型

| 角色 | 判断条件 | 可用功能 |
|---|---|---|
| Guest | 没有有效 Keystone bridge 会话或 Auth0 会话 | 查看公开实验、运行免费本地实验、编辑本地源码、导入导出本地数据 |
| 登录用户 | Keystone bridge 返回有效 Bearer 会话，或 Auth0 会话有效 | 保存本地身份关联信息、访问登录用户内容和后续同步功能 |
| 付费用户 | Keystone 当前权限包含 `forgelab:premium` | 访问付费实验、扩展工具链和受限内容 |
| 管理员 | Keystone 当前权限包含 `permission:manage` 或 `forgelab:admin` | 进入 Administrator 页面，管理目录、发布检查、角色和许可证记录 |

角色默认拒绝。管理员和付费功能在没有对应 Claim 时不可见或返回拒绝状态。前端状态只用于界面体验。真正需要保护的 API、付费内容和管理写操作必须由服务端验证 Token、签名、issuer、audience、过期时间和权限。

## 登录流程

1. 用户点击 `Sign in`。
2. ForgeLab 打开 `https://dash.likanug.top/login`，并附带已登记的 `forgelab_origin`。
3. Keystone 登录成功后回到 `/forgelab/session`。bridge 只向原始窗口发送目标来源匹配的 `postMessage`。
4. ForgeLab 将 access token 保存在当前页面内存，并调用 `/api/v1/forgelab/access` 获取服务端计算的角色和能力。
5. 页面刷新时通过 Keystone 的加密 LiveView 会话刷新 token。浏览器不保存 refresh token、Client Secret 或 JWT 私钥。
6. 用户点击 `Sign out` 后，bridge 撤销当前 Keystone 会话并清除页面内存状态。

Auth0 仅在配置 `VITE_AUTH0_DOMAIN` 和 `VITE_AUTH0_CLIENT_ID` 时作为可选回退。Auth0 回退使用 Authorization Code + PKCE、内存缓存和 Refresh Token Rotation。

Auth0 SPA 配置由 `VITE_AUTH0_DOMAIN`、`VITE_AUTH0_CLIENT_ID` 和可选的 `VITE_AUTH0_AUDIENCE` 提供。示例见 `web/.env.example`。实际值不得提交到 Git。

## Claim 约定

Auth0 Post-Login Action 应写入命名空间 Claim。命名空间必须使用 HTTPS URL，并且不能使用 Auth0 保留 Claim 名称。

```js
exports.onExecutePostLogin = async (event, api) => {
  const namespace = 'https://forgelab.likanug.top/';
  const roles = event.authorization?.roles ?? [];
  const entitlements = event.user.app_metadata?.entitlements ?? [];
  const plan = event.user.app_metadata?.plan ?? 'free';

  api.idToken.setCustomClaim(namespace + 'roles', roles);
  api.idToken.setCustomClaim(namespace + 'entitlements', entitlements);
  api.idToken.setCustomClaim(namespace + 'plan', plan);
};
```

付费状态由支付系统或人工审批写入 Auth0 `app_metadata`。浏览器不能自行修改 `app_metadata`。支付系统通过服务端 Webhook 更新状态，服务端在每次受保护请求中重新核验有效 Token 和权益。

## 页面门控

- Personal 页面对 Guest 开放。
- Administrator 入口要求 Keystone `capabilities.admin=true`，或 Auth0 回退 Claim 中包含 `admin`。
- 付费实验要求 Keystone `capabilities.premium=true`，或 Auth0 回退 Claim 中包含 `pro`。
- Signal Console 的本地免费实验允许 Guest 运行。付费实验的资源和运行接口必须由服务端或签名资源清单保护。
- 登出后清除 UI 中的用户信息、角色状态和受保护内容缓存。IndexedDB 只保存本地实验数据，不保存 Token。

## API 信任边界

当前 Unkernel 实验在浏览器本地执行。它不能证明用户身份，也不能提供可信的付费或管理员结果。需要登录的 ForgeLab 服务接口由 Keystone Phoenix 提供，并执行以下检查。

1. 读取 `Authorization: Bearer <token>`。
2. 使用 Keystone JWK Set 验证签名和 `kid`。
3. 核对 `iss`、`aud`、`exp`、`sub`、会话状态和权限版本。
4. 调用或复用 Keystone 的 `forgelab:read`、`forgelab:run`、`forgelab:premium` 和 `forgelab:admin` 判定。
5. 重新从 Keystone 服务端记录读取付费状态，不能只依赖前端传入的 plan。
6. 记录用户 ID、动作、资源和拒绝原因，避免记录 Token 内容。

Keystone 能力接口为 `GET https://dash.likanug.top/api/v1/forgelab/access`。该接口只接受人类 Bearer 会话，不接受 API Key。接口返回的 `plan`、`entitlements` 和 `capabilities` 是当前权限表计算结果，页面不能自行提升这些字段。生产环境必须将 `https://lab.likanug.top` 加入 `CORS_ALLOWED_ORIGINS`。

## Auth0 Dashboard 配置

Single Page Application 需要配置以下地址。

- Allowed Callback URLs
  - `http://localhost:5173`
  - `https://lab.likanug.top`
- Allowed Logout URLs
  - `http://localhost:5173`
  - `https://lab.likanug.top`
- Allowed Web Origins
  - `http://localhost:5173`
  - `https://lab.likanug.top`
- Token Endpoint Authentication Method
  - `None`

Auth0 应用不能配置 Client Secret。登录、角色 Claim、付费权益和 API audience 配置完成后，才可以把 `VITE_AUTH0_*` 注入 Pages 构建环境。

## 当前实现边界

`web/src/auth.ts` 已提供 Keystone bridge 登录、注销、页面刷新后的会话恢复、能力接口读取，以及 Auth0 可选回退。未配置身份服务时显示 Guest 状态。Administrator 页面使用 Keystone `capabilities.admin` 门控。Keystone Phoenix 已提供服务端权限目录、session bridge 和 `/api/v1/forgelab/access` 能力接口。开发计划记录 Keystone 侧生产 CORS 配置已写入 Fly 配置；真实生产登录、刷新、注销、角色/能力与支付权益同步仍待实际验收。不得将配置记录等同于生产验证。

## Keystone 服务端错误契约与客户端状态（PR #76 已合并）

唯一服务端契约：[Keystone Phoenix 接入说明（准确主线）](https://github.com/bruceblink/keystone-phoenix/blob/70b16ca16368dbe079010c619aa59c5c932a8d9f/docs/12-forgelab-integration.md)。

- 桥接 authenticated 与 REST HTTP 200 均成功、身份一致且访问令牌未到期才发布权限；不信任桥接缓存能力作为最终结果。
- 桥接 unavailable + authorization_unavailable / service_unavailable 与 REST 503 保留明确不可用状态，清除内存令牌和权限，不主动请求注销共享会话。signed_out 或 REST 401 为未登录；denied 或 REST 403 为拒绝。
- 弹窗/iframe 精确来源、目标来源、消息类型和源窗口均须匹配；超时清理监听器，新的操作使旧请求代次失效。REST 请求设置 10 秒超时；访问令牌到期清理本地状态。
- 显式退出立即清除本地权限；未确认退出保持本地未登录并允许重试退出，不自动恢复旧会话。服务端原子撤销已由 Keystone PR #58 验收，生产双站点 Cookie 仍须独立验收。
- 管理员能力消失时退出管理视图并清理其 DOM；公开实验、工作区、本地执行不受影响。客户端不承担服务端授权职责。

Keystone Phoenix 联合认证维护（2026-12-14，候选）：服务端 [PR #57](https://github.com/bruceblink/keystone-phoenix/pull/57) 已合并至 ce9b09a18b0eff2b07bc498be93f9e65a7d2c7d0，[CI](https://github.com/bruceblink/keystone-phoenix/actions/runs/49223748943) 测试及 Fly.io 部署成功。ForgeLab 消费端仅在桥接和新鲜 REST 能力校验成功后发布认证状态；503、403、401、超时及非法响应清除令牌、角色和权益，区分不可用与正常退出；绑定消息来源窗口与请求代次，禁止迟到响应恢复旧权限。令牌到期清理、管理员视图退出及重试状态已接入。恢复工作区实际认证专项 27/27、Web 72 通过/1 项缺少产品制品而跳过、TypeScript 通过、真实 Chromium 159.0.8154.6 模拟 HTTPS 跨来源回归 1/1。Node 24.22.1 非冻结 24.22.3，完整远端 PR CI 通过并合并（73 项 Web、35 项浏览器）；准确主线复验以实际结果为准，不等于生产双站点登录、Cookie 或跨站部署验收。未改 Runner、合同、Go/Unkernel 冻结环境、依赖锁及部署配置。

## 联合安全 POST 注销协议（候选）

联合 POST 注销迁移（候选）：正式 ForgeLab 地址 https://lab.likanug.top，Keystone 地址 https://dash.likanug.top；Keystone 仓库 fly.toml 来源配置与之匹配，不修改部署设置。客户端采用 credentials:include 的 JSON POST /forgelab/session/logout，严格校验确认，5 秒超时终止请求、拒绝重定向、任何失败不回退 GET；503 保持未确认注销及重试。新增 12 项客户端回归，认证专项 39/39、Web 84 通过/1 项缺少完整制品跳过、TypeScript、Chromium 159.0.8154.6 受控跨来源专项 2/2。模拟 HTTPS 同站点测试 Cookie 发送、503 保留、200 清除；无生产流量或凭据。Node 24.22.1 非冻结 24.22.3、pnpm 12.24.0，完整冻结远端门禁待验收。先验收并部署 Keystone 新 POST 接口，再按 ForgeLab 自身门禁迁移生产客户端，最后单独删除旧 GET；缺失 Referer 的旧客户端可能安全失败。未验收生产真实 Cookie、COOP/COEP 与并发刷新/注销，不改 Runner、合同、环境锁、依赖锁、CI 工作流或生产部署。

新客户端不降级旧 GET。服务端新 POST 必须先验收并部署。不能用 Pages 预览域或 Auth0 claim namespace 代替实际 ForgeLab 来源。

## F3 离线与 Cloudflare Access 边界

截至 2026-11-30，生产主域 `lab.likanug.top` 使用在线构建，无 Service Worker 注册。受保护 Pages 预览的默认域和通配预览域均拒绝所有访问，Cloudflare Access 不等同于 Keystone 应用鉴权。隔离环境仅验证了回调查询保留和同源 API 不缓存；未验证真实 Keystone 会话、管理员/付费权限撤销或 Access 登录。离线资源安装使用 credentials:omit；受保护预览的合法认证路径及其资源请求兼容性待设计和验收。不得把 Token、能力响应或付费资源当作可公开预缓存数据。不要为测试绕过或擅自更改 Access 策略。
