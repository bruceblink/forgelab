# G6：第五项独立模块的产品候选验收

基线：`e891d8eddd5ef7555cfa3f980c2709da747a111e`。本增量仅在候选构建中增加 `go-sample-summary` v2。保留 v1 私有历史源与双修订验收；不注册旧修订，不改共享 Runner、环境锁、协议、资源预算、生产入口或发布权限。G6 仍为 PARTIAL。

## 真实产品构建

2026-12-26 在隔离 macOS ARM64 工作区，Go 1.27.4、Node 24.22.3、pnpm 12.24.0、Chromium 159.0.8154.6，Python 3.13.18（本机不具备冻结 3.14.11）。执行实际声明解析、源 Git 对象与完整 inventory 校验、依赖归档获取、共同 Builder、暂存、安装器与静态验证；不将局部本机验证视为冻结 Linux CI。

五项 corpus 真实生成，原四项生成 catalog 对象逐项完整相等。第五项 v2 与 [真实私有双修订记录](g6-sample-summary-private-guest-20261225.md) 的完整收据相等。其 Digest：

- Manifest：`40abc73f0aeed461272994d1c3d42c082de2b56209647d8bd8d2fa2c2f1904da`
- artifact：`4a9de511ec1683eca273b6dc017a6c00f7f07769f21d8865531bb9cdadba73c8`
- base module：`9be3a1ee5262cae87a9394ab523c124cbc960eb4a991c65993fc5ea5ec4549f9`

实际静态构建为 57 个文件，共 144217878 字节，原五份 Runner notice 摘要不变。源码索引 SHA-256 `9ac033b52b75de9bb8f8be29d6bf559f220c5f0de65bd55cc653d0c39a8e6956`，包含固定 v2 Git 来源及全部身份。制品集合 7/7，声明/索引/notice 21/21，带实际制品 Web 85/85，TypeScript 与 Vite 构建通过。Go `vet`、`test -race -count=1` 及两个实际 Linux ARM64 目标编译通过，非 Guest 证据。

## 真实工作区

Chromium 实际构建、回环网络隔离测试 1/1，55.067 秒。新候选运行 `638d6ebe-19d8-475f-9ce0-218bccf7e9a9` 耗时 6591ms；6 编译单元、2 测试目标、2 检查全部成功，含 `TestFormat/extremes`，正常停止 Guest 与终止 Worker。验证五个独立 IndexedDB 工作区键、v1 真正历史收据的跨修订导入拒绝、工作区重载、隔离保存、fallback 与 reset；保留原有 Stage 01/05 等真实验证。仅证明本次回环产品候选。

## 真实离线

实际五实验离线矩阵 6/6，79.366 秒。Service Worker 发布集合 60 文件、144250403 字节，离线 Manifest SHA-256 `862d3dc5199663347c4669a69f7e7325519fe2dba0cec281b96f912da5617f43`。全部五项运行成功；v2 运行 `687e1697-b30c-487a-94f0-8d2835d41a9f` 6828ms、6 编译单元、2 测试目标、2 检查，完整退出清理。四个固定实验的缓存分片损坏均 `ARTIFACT_UNAVAILABLE`，未启动 Guest、Worker 终止。所有应用网络请求、网络成功响应均为 0；15 个 Service Worker 自更新探测被阻断。保留原三项损坏回归并增加第五项候选。原始实测日志中的历史 `FOUR_REGISTERED_OFFLINE_PASS` 文本标签未随测试数量更新，本候选更正为 `FIVE_REGISTERED_OFFLINE_PASS`，实际通过的五条运行收据才是证据。

## 双修订产品 Worker 验收

通过实际固定源重建两版私有候选，完整收据与 #81 一致。真实 Chromium/Unkernel 扩展为 8/8：保留原六用例，再以实际 Vite 编译 Worker 验证 v1 拒绝 `RESULT_INVALID`（Guest 未启动、Worker 终止）和 v2 成功（6770ms，6 编译单元、2 测试目标、2 检查）；v2 测试二进制及编译单元摘要与私有 v2 正向运行完全一致。实际 Worker SHA-256 `4a6acf91dde229c88150902d6afc81d7501041592c911a22b67c262c3faaa94a`。本地日志与正式候选完整 CI 分别保存，不覆盖 #81 原始凭证。

## 产品生命周期专项

真实 Chromium 产品专项 4/4（29.3 秒）：实际 Guest 编译时取消并重跑、资源加载期限到达并重跑、缺失及损坏资源拒绝并重跑、全部五项声明展示一致。取消后 Worker 终止，但 Guest 停止状态为 `unconfirmed`，不将其表述为已证明完整 Guest 停止。冻结环境静态回归 18/18。本地原全量未过滤 Browser Runtime 及 Python 3.14.11 专项未重复运行，必须由准确 PR/main CI 完成。

[机器验收记录](g6-sample-summary-product-candidate-20261226.json) 保留实际构建、静态 inventory、工作区、离线、双修订 Guest 和新增生命周期收据、原始日志摘要。它不包含正式 CI 未执行结果。

## 验收边界

此记录不等于正式注册。候选 PR 必须等待准确头四项必需 CI，全部未过滤浏览器、真实 Guest、工作区、离线、静态来源/notice 等适用证据。合并后须核验准确 main push 结果及静态归档。核心摘要冻结与 Release 技术治理仍属独立后续增量。禁止以该候选部署或发布，不提前进入 F1 或 B。
