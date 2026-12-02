# DBL-1 完整 Go 模块编译与 Guest 执行设计

版本：DBL-1/full-go-module-v1
状态：设计门禁；尚未注册实验，尚未执行真实 Guest。

本阶段必须支持完整 Go module 编译，而不是单文件片段或部分 package。实验在固定、离线、可审计的 module closure 内完成多文件、多 package 的 compile、link、test 和运行。ForgeLab 仍是 Local-first、Unkernel-only 平台，禁止宿主任意命令、宿主目录、外网下载和远程执行服务。

## 支持范围

- 固定 Go 1.27.4、linux/arm64 和固定 Unkernel release。
- 每个实验使用固定 module graph。允许多个 Go 源文件和多个内部 package，package graph 由 manifest 明确列出。
- 依赖只来自 manifest 绑定的标准库与预构建 module archive。禁止 go get、go mod download、代理访问和任意 replace。
- Guest 内执行完整 compile、link、testmain 和测试程序。不能用宿主 Go 编译结果代替 Guest 结果。
- Stage 01 与 Stage 05 首先以完整 module 适配，保留原始 package 边界、测试 fixture 和历史 vectors。

## Module manifest

Manifest 必须绑定 module path、Go 版本、所有 package、每个文件的相对路径与 SHA-256、依赖模块版本与 archive 摘要、生成的 importcfg/testmain 摘要、source commit/tree、stage tag、适配器 revision、artifact 摘要和资源预算。

拒绝单文件伪装成 module、未列出的 package、未绑定的 import、目录逃逸、重复路径、未知字段、重复 JSON key、浮动 main/tag、动态依赖和超出预算的构建。Manifest 摘要覆盖规范化 JSON 字节。构建前重新解析 stage tag 并核对 commit/tree，差异返回 manifest_error，不进入编译。

## 构建管线

1. 校验请求只引用固定 experiment/revision。
2. 校验 manifest、source tree、module graph、文件摘要和依赖 archive 摘要。
3. 在 Guest 临时目录按 manifest 重建完整 module，拒绝其他文件。
4. 使用固定 Go 1.27.4 生成 importcfg，按依赖拓扑排序离线编译 package 并链接。
5. 编译固定 testmain，执行注册测试，合并并限制输出。
6. 记录真实 exit code、每个 package 的编译状态、artifact/module/manifest 摘要和资源测量。
7. 先停止 Guest，再终止 Worker；取消、deadline、编译失败和清理失败返回结构化失败。

## Runner Contract v1 扩展

现有 errgroup v1 请求与结果保持兼容。完整 module 实验新增固定字段：module_manifest_sha256、module_path、packages、package_artifact_sha256、test_binary_sha256。终态新增 manifest_error、compile_error、link_error、test_error、dependency_error。succeeded 必须同时满足所有 package 编译成功、link/test exit code 为 0、注册 checks 各出现一次 PASS、输出未截断和清理成功。

## DBL-1 验收矩阵

Stage 01 与 Stage 05 必须覆盖多文件、多 package 正向编译和测试；缺文件、错误 package、未声明 import、循环依赖、错误 Go 版本、错误目标架构；目录逃逸、绝对路径、重复路径、未知字段、重复 JSON key、篡改文件和篡改 archive；编译错误、link 错误、测试非零退出、输出超限、deadline、cancel、Worker 重建和独立重跑。Stage 05 的三代 key vectors、Int64 alias、duplicate/conflict、CRUD/restart 和跨 handle 并发测试必须来自固定外部 fixtures。

native Go test/race/vet 仍是开发对照，不是用户执行后端。