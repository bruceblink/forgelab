# ForgeLab 鉴权设计

ForgeLab 的页面运行在 Cloudflare Pages。当前主域 `lab.likanug.top` 开放访问。应用鉴权使用 Auth0 SPA JS。Auth0 配置存在时，页面启用登录和角色门控。没有配置 Auth0 时，页面保持 Guest 本地模式，便于继续开发和本地实验。

## 角色模型

| 角色 | 判断条件 | 可用功能 |
|---|---|---|
| Guest | 没有有效 Auth0 会话 | 查看公开实验、运行免费本地实验、编辑本地源码、导入导出本地数据 |
| 登录用户 | Auth0 会话有效，邮箱可选验证 | 保存本地身份关联信息、访问登录用户内容和后续同步功能 |
| 付费用户 | Auth0 Claim `https://forgelab.likanug.top/entitlements` 包含 `pro`，或 `plan` 为 `pro` | 访问付费实验、扩展工具链和受限内容 |
| 管理员 | Auth0 Claim `https://forgelab.likanug.top/roles` 包含 `admin` | 进入 Administrator 页面，管理目录、发布检查、角色和许可证记录 |

角色默认拒绝。管理员和付费功能在没有对应 Claim 时不可见或返回拒绝状态。前端状态只用于界面体验。真正需要保护的 API、付费内容和管理写操作必须由服务端验证 Token、签名、issuer、audience、过期时间和权限。

## 登录流程

1. 用户点击 `Sign in`。
2. SPA 使用 Auth0 Universal Login 跳转登录。
3. Auth0 通过 Authorization Code + PKCE 返回 `code` 和 `state`。
4. SPA 调用 `handleRedirectCallback()`，清理回调参数并恢复会话。
5. SDK 使用内存 Token Cache 和 Refresh Token Rotation。浏览器代码不保存 Client Secret，也不使用 `localStorage` 保存 Token。
6. 用户点击 `Sign out` 后，Auth0 清理会话并跳回当前站点。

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
- Administrator 入口在 Auth0 配置存在时要求 `roles` 包含 `admin`。
- 付费实验在 Auth0 配置存在时要求 `entitlements` 包含 `pro`。
- Signal Console 的本地免费实验允许 Guest 运行。付费实验的资源和运行接口必须由服务端或签名资源清单保护。
- 登出后清除 UI 中的用户信息、角色状态和受保护内容缓存。IndexedDB 只保存本地实验数据，不保存 Token。

## API 信任边界

当前 Unkernel 实验在浏览器本地执行。它不能证明用户身份，也不能提供可信的付费或管理员结果。后续 API 应部署为 Cloudflare Worker 或其他独立服务，并执行以下检查。

1. 读取 `Authorization: Bearer <token>`。
2. 使用 Auth0 issuer 的 JWKS 验证签名。
3. 核对 `iss`、`aud`、`exp` 和 `sub`。
4. 使用 `permissions` 或命名空间 Claim 检查 `admin`、`pro` 权限。
5. 重新从服务端记录读取订阅状态，不能只依赖前端传入的 plan。
6. 记录用户 ID、动作、资源和拒绝原因，避免记录 Token 内容。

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

`web/src/auth.ts` 已提供 Auth0 SPA 初始化、回调处理、登录、登出、角色 Claim 和权益 Claim 读取。未配置 Auth0 时显示 Guest 状态。Administrator 页面会在 Auth0 已配置且用户没有 `admin` 角色时拒绝进入。真实 API 权限和支付 Webhook 属于后续鉴权阶段。
