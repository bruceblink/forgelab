# ForgeLab

Browser-native、Local-first 的系统工程实验室，使用 Unkernel 作为唯一实验执行引擎。

目标是一个静态 Web 页面：阅读实验、运行真实 Linux 程序、观察行为、修改代码并验证。初期无需 VPS、PaaS、服务端 API、远程 Runner 或数据库。历史 Go API 与 Native Runner 已从本阶段工作树清理，旧实现可从 Git 历史查阅。不提供运行时 fallback。原生 Go test/race 仅用于开发期行为对照。

## 当前开发阶段

浏览器固定 errgroup v1 参考实现已经通过真实 Chromium 正向与负向验收（[PR #2](https://github.com/bruceblink/forgelab/pull/2)）。固定实验已通过真实浏览器验收；P2 新增受限 Go 编辑编译，真实浏览器验收仍待 CI。尚未生产发布、离线缓存或支持其他语言。

## 开发

要求 Linux 构建环境、Go 1.27.4、Node 24、curl/sha256sum，以及能够下载已固定摘要的 Unkernel 发布包。

```sh
bash scripts/build-browser-assets.sh
bash scripts/build-go-lab.sh
cd web
npm install
npm test
npm run build
bash ../scripts/build-lifecycle-fixtures.sh
npx playwright install chromium
npm run test:browser
npm run dev
````

上游版本固定为 v0.2.0-261127-3b71fa5。部署仅包含 web/dist（Cloudflare Pages 或 Workers Static Assets）；不要发布负向测试资源。正向 Browser Runtime CI 生成静态发布包和逐文件摘要，公开发布前须完成 [Cloudflare 发布门槛](docs/cloudflare.md)。使用支持 JSPI 的浏览器。浏览器结果是本地学习证据，不是可信服务端认证。参考 [开发计划](DEVELOPMENT_PLAN.md)、[设计](docs/design.md)、[MVP](docs/mvp.md) 和 [Runner Contract](runner/contract/v1/contract.md)。

## 贡献流程

从最新 main 创建独立分支，经 PR 审查和 CI 验收后使用 Rebase and Merge。提交允许使用 GitHub noreply 邮箱，不直接修改 main。浏览器真实验收是执行层改动的合并前提。

Go Lab 与参考 fixture 的构建工具链统一固定 Go 1.27.4；现有实验 v1 的 go.mod 最低语言版本及 Guest -lang=go1.22 保持不变。CI 必须重新验证实际 Guest 编译、链接与验收。
