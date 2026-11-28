# ForgeLab

Browser-native、Local-first 的系统工程实验室，使用 Unkernel 作为唯一目标实验执行引擎。

目标是一个静态 Web 页面：阅读实验、运行真实 Linux 程序、观察行为、修改代码并验证。初期无需 VPS、PaaS、服务端 API、远程 Runner 或数据库。历史 Go API/可信本地 Runner 暂保留在仓库作为迁移基线，不进入浏览器应用或部署产物，不做运行时 fallback。

## 当前开发阶段

浏览器固定 errgroup v1 参考实现的执行适配（待真实浏览器 CI 验收）。还没有完成可编辑编译、生产发布、离线缓存或多语言工具链。

## 开发

要求 Linux 构建环境、Go 1.23.2、Node 24、curl/sha256sum，以及能够下载已固定摘要的 Unkernel 发布包。

```sh
bash scripts/build-browser-assets.sh
cd web
npm install
npm test
npm run build
npx playwright install chromium
npm run test:browser
npm run dev
````

上游版本固定为 v0.2.0-261127-3b71fa5。部署仅包含 web/dist（Cloudflare Pages 或 Workers Static Assets）；不要发布负向测试资源。使用支持 JSPI 的浏览器。浏览器结果是本地学习证据，不是可信服务端认证。参考 [开发计划](DEVELOPMENT_PLAN.md)、[设计](docs/design.md)、[MVP](docs/mvp.md) 和 [Runner Contract](runner/contract/v1/contract.md)。
