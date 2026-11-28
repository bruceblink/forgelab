# 静态托管（待验证）

初期仅部署 web/dist。推荐 Cloudflare Pages Direct Upload 或 Workers Static Assets，禁止服务端业务 Worker。先执行正向构建（FORGELAB_NEGATIVE_CONTROL=0）、真实浏览器测试；负向构建绝不能发布。检查 dist 中所有文件不超过 25 MiB，确认 _headers 与 Wasm 文件存在。使用同源资源，不依赖 HTTP Range 或 Wisp。

预览 URL 必须验证 HTTPS、COOP=same-origin、COEP=require-corp、Wasm Content-Type application/wasm、crossOriginIsolated、JSPI、正向实验、取消与重置。预览成功前不替换正式站点。本 PR 不创建云资源、不修改域名、不产生付费。生产发布还需核验 GPL 对应源代码及许可证分发义务。
