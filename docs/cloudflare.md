# Cloudflare 静态托管

当前使用 Cloudflare Pages 静态托管，不引入计算实例。项目名称为 `forgelab`，正式入口为 `https://lab.likanug.top`，Pages 默认域名为 `forgelab-11q.pages.dev`。GitHub 仓库 `bruceblink/forgelab` 的 `main` 分支已启用生产自动部署，主域和预览域当前开放访问。不创建付费服务，不启用 Functions。登录由 Keystone Phoenix 的 `https://dash.likanug.top` session bridge 提供。

当前生产资源对应 ForgeLab `main` 提交 `2b160d7`。部署 URL 由 Pages 自动生成，正式入口使用 `https://lab.likanug.top`。主域和预览域当前开放访问。

## 构建与交付

在可信 Linux 构建环境：

```sh
FORGELAB_NEGATIVE_CONTROL=0 bash scripts/build-browser-assets.sh
bash scripts/build-lifecycle-fixtures.sh
cd web
pnpm install --frozen-lockfile
pnpm run build
pnpm exec playwright install chromium
pnpm run test:browser
cd ..
node scripts/verify-static-site.mjs web/dist > static-site-inventory.json
```

Browser Runtime 的正向矩阵在真实 Chromium 测试后生成 `forgelab-static-reference-<commit>` CI artifact，内含 dist 和逐文件 SHA-256 inventory。负向矩阵不生成发布包。预检拒绝负向 fixture、损坏或超限文件、缺失响应头和测试产物。上传时只选择 dist 目录，不上传 inventory 或源码工作区。每个静态文件不超过 25 MiB。

## 公共发布门槛

1. 确认提交、正向 Browser Runtime 和 inventory 对应同一构建，禁止发布负向测试包。
2. 核查 Unkernel SDK、Linux、BusyBox、Guest 工具、其他随包分发组件的许可证与完整对应源码分发义务。站点携带 upstream LICENSE、LICENSE-MIT、THIRD-PARTY.md 与固定版本源码索引，但这不等同于对应源码审核已经完成。未完成审核前不做公共部署。
3. 在获准的 Cloudflare 账户创建免费 Pages Direct Upload 项目（不启用 Functions），先上传预览分支；不修改其他项目或自定义域名。
4. 预览 URL 验证 HTTPS、COOP/COEP、Wasm MIME、crossOriginIsolated、JSPI、正向实验及取消重置。检查静态资源版本一致，Guest 无外部网络，不依赖 Wisp 或 HTTP Range。
5. 预览合格后再发布正式分支，保留上一个经验证部署和 inventory。失败不切换生产。

参考：[Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)、[Pages Headers](https://developers.cloudflare.com/pages/configuration/headers/)、[Pages Limits](https://developers.cloudflare.com/pages/platform/limits/)。

CI artifact 不是 Cloudflare 部署。合并到 `main` 后由 Pages 自动构建和发布。生产部署完成后检查提交摘要、构建阶段、响应头、Wasm MIME、`crossOriginIsolated`、JSPI、正向实验和取消重置。Browser Runtime 工作流的负向矩阵必须先安装 pnpm，再执行完整浏览器矩阵。公共匿名开放前仍需完成 Unkernel GPL 对应源码审核。
