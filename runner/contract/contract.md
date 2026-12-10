# ForgeLab Unified Runner Contract — 统一完整 Go Module 执行规范

- 状态：现行权威设计基线（DESIGN BASELINE）；2026-12-03 统一重构决议。不是已实现或已验收的运行时。
- 审查基准：2026-12-03；ForgeLab PR #24 / `cc847de971aa71961d764e050a98b64830fab1a4`。2026-12-03 已重新核对远端 main 与开放 PR #25（`ba710fe5aa22d6e96eb32dc2c08d3f0eceb367d1`）。后续实施前仍须重新核对。
- 唯一权威路径：`runner/contract/contract.md`。统一协议 `contract_version=2`，Manifest `schema_version=2`，规范化算法 `FL-CJSON-1`。版本号仅用于拒绝不匹配的协议/缓存，不代表同时维护 v1/v2。
- 依据用户最新决策：允许破坏性重构；不保留旧固定二进制模式、单文件编译器、Execution Profile 分派、协议兼容层和运行时降级路径。所有实验统一在完整 Go Module 管线编译、链接、测试；保留教学功能和历史验收证据，不保留旧执行实现。
- Go 1.27.4、Local-first、Unkernel-only、固定依赖闭包；不改冻结 tag，不部署或发布，不启动竞争性运行时实现。历史文档 PR 的授权不构成发布授权；实施另按门禁。现行研发责任及协同规则见第 11 节。

## 0. 证据、决议与待核验项

2026-12-07 状态更正（不改变协议语义）：[PR #25](https://github.com/bruceblink/forgelab/pull/25) 实际已合并（`8df830b0c807cc9f6125d52142f9c91d5abda458`），旧兼容式实现不构成本契约验收，必须按 G4/G6 替换。下方关于开放 PR #25 的描述是 2026-12-03 历史观察。当前阶段状态与执行顺序以 [线性开发计划](../../DEVELOPMENT_PLAN.md) 为准。

直接审查的固定快照：

- [ForgeLab PR #24](https://github.com/bruceblink/forgelab/pull/24)
- [完整 Module 设计](https://github.com/bruceblink/forgelab/blob/cc847de971aa71961d764e050a98b64830fab1a4/docs/dbl-1-full-go-module.md)
- [适配器契约](https://github.com/bruceblink/forgelab/blob/cc847de971aa71961d764e050a98b64830fab1a4/docs/dbl-1-adapter-contract.md)
- [DBL-0 基线](https://github.com/bruceblink/forgelab/blob/cc847de971aa71961d764e050a98b64830fab1a4/docs/database-systems-lab.md)
- [Runner Contract](https://github.com/bruceblink/forgelab/blob/cc847de971aa71961d764e050a98b64830fab1a4/runner/contract/v1/contract.md)
- [protocol.mjs](https://github.com/bruceblink/forgelab/blob/cc847de971aa71961d764e050a98b64830fab1a4/web/src/runtime/protocol.mjs)、[host.mjs](https://github.com/bruceblink/forgelab/blob/cc847de971aa71961d764e050a98b64830fab1a4/web/src/runtime/host.mjs)、[guest.mjs](https://github.com/bruceblink/forgelab/blob/cc847de971aa71961d764e050a98b64830fab1a4/web/src/runtime/guest.mjs)、[compiler.mjs](https://github.com/bruceblink/forgelab/blob/cc847de971aa71961d764e050a98b64830fab1a4/web/src/runtime/compiler.mjs)、[build-go-lab.py](https://github.com/bruceblink/forgelab/blob/cc847de971aa71961d764e050a98b64830fab1a4/scripts/build-go-lab.py)、[build-go-lab.sh](https://github.com/bruceblink/forgelab/blob/cc847de971aa71961d764e050a98b64830fab1a4/scripts/build-go-lab.sh)、[host.test.mjs](https://github.com/bruceblink/forgelab/blob/cc847de971aa71961d764e050a98b64830fab1a4/web/tests/host.test.mjs)

| ID | 观察事实 | 修订要求 |
|---|---|---|
| C01 | 两份 DBL-1 文档重复定义编译管线和字段 | 唯一 Runner Contract，其他文件只引用 |
| C02 | “规范化 JSON”无字节级定义，现有 `JSON.parse` 不能检出重复键 | 严格原始字节解析、确定性序列化、固定摘要 |
| C03 | `fromGuest()` 固定白名单不识别 manifest/dependency/link/test_error | 统一协议解析、稳定错误映射 |
| C04 | `CHECKS`、`parseChecks()`、`validate()` 固定为 errgroup；结果丢弃新字段 | 注册表绑定目标、package-qualified checks、严格结果校验 |
| C05 | “构建前重新解析 Tag”未区分发布构建与离线用户运行 | 发布前在线核验，不在浏览器访问 GitHub |
| C06 | package graph 没有测试变体、importcfg、linkcfg、测试入口的精确模型 | 分离 package 与 compile unit 的 DAG |
| C07 | compileGuest 的 compile/link/setup 异常均可被归为 compile_error；清理失败覆盖原因 | 分阶段分类并保留 cause_reason；删除旧模式分支 |
| C08 | 缺乏固定字节、负向与跨语言测试 | 随附向量文件；生产历史 WAL 另行固化 |

PR #24 已解决设计层单文件限制，不重复修复。开放的 [PR #25](https://github.com/bruceblink/forgelab/pull/25) 仍保留旧单文件兼容分支，将多个源文件传给固定 package/compiler recipe，未达到本规范的全量 package/测试变体依赖图；不得作为完整 Module 验收证据，也不得按原设计合并。该段为当时的设计审查记录；后续实施方应对齐实际主线后重构或替换，不把历史分支状态当作当前事实。当前没有 DBL 注册条目，没有真实 Stage 01/05 Guest 证据。DBL-0 的依赖闭包、许可证、实际 native 测试与历史 WAL 证据未闭合。

**重要边界修正：**冻结 Stage 01 tree 实际只有 `go.mod`、`stages/stage01/kv/store.go` 与 `store_test.go` 等构建相关文件，只有一个 package。完整性不等于文件或 package 数量下限；不得为满足多包验收篡改冻结源码。Stage 05 tree 包含 KV、B+Tree、Pager、WAL、Durable KV、Codec、Table 等七个 package 及 `testdata/history_check.go`。独立多文件、多包样例用于验证编译器通用能力，Stage 05 用真实完整 graph 验证。Stage 01 仍须执行其完整 module 及注册测试。

## 1. 规范权威与适用范围

1. `runner/contract/contract.md` 是唯一人类可读规范，完整定义请求、registry、Manifest、规范化、构建图、运行事件、结果、错误、清理、验收与版本。机器可读 schema 与固定向量是其一致性产物，不另立语义。
2. 在一次受控替换中退役 `runner/contract/v1/contract.md` 及上一版拟新增的 `go-module.md`/`go_module_v1`（后者尚未实现则不创建）。`docs/dbl-1-full-go-module.md` 与 `docs/dbl-1-adapter-contract.md` 不再保留规范正文，合并有用的 DBL 业务验收内容到 `docs/database-systems-lab.md` 后删除重复文件；`DEVELOPMENT_PLAN.md`、其他文档只引用统一规范。Git 历史保留，不重写历史、不删除冻结 tag。
3. 只有一个 registry、请求 validator、Manifest validator、依赖图构建器、Guest 编译器、宿主状态机、结果 validator 和错误映射。固定实验与编辑实验仅以 manifest 中允许替换的文件集合区分；无 `mode`/`profile` 字段、无固定预编译测试二进制执行、无旧单文件 fallback、无宿主/远程执行。
4. Local-first、Unkernel-only，Go 1.27.4，linux/arm64，GOARM64=v8.0，CGO_ENABLED=0，单 vCPU。用户运行禁止宿主 Go、任意命令、任意目录、外部网络、动态依赖下载、go get/go mod download/go generate、go.work、任意 replace。
5. 完整 module = 固定来源、目标和构建约束下全部构建相关文件、所有活动 package、测试变体、依赖与注册测试闭包。保留原始 package 边界。允许自然的单包 module；不将多包 module 裁剪为片段。所有 module 自有 package 每次在 Guest 内编译；标准库和固定第三方 archive 可在制品构建期预制。
6. 首个统一实现支持纯 Go 库 package、同包与外部测试、固定 build constraints、固定 testmain。模块自有汇编、cgo、embedcfg、动态生成、活动命令 package 的额外链接不在首个切片；真实 module 如需这些特性，先扩展受审查的统一契约，不得静默跳过活动源码。`testdata` 是 fixture，不自动作为 `./...` package。特殊 Go 测试语义必须等价支持或阻塞注册。
7. 工具链统一 `go1.27.4`；语言级别从已验证 `go.mod` 绑定为 `go1.N`（N 为工具链支持的语言版本），不按实验硬编码两条管线。冻结 Stage 01/05 的 go.mod 是 Go 1.27，因此 `-lang=go1.27`；errgroup 迁移时按真实 go.mod 核对语言级别，保留行为，不依赖旧 compiler。

## 2. 统一请求、registry 与编辑输入

公共结构化对象必须精确包含六个字段：

```json
{"contract_version":2,"run_id":"run-123","experiment":"go-errgroup-cancellation","revision":"v2","timeout_ms":60000,"edits":[]}
```

- `contract_version` 必须为整数 2；`run_id` 去空白后非空、原 UTF-8 <=128 字节；`experiment`/`revision` 必须精确命中固定 registry；`timeout_ms` 为 1000–120000 的整数，且不得超过已绑定 registry 上限。
- `edits` 必需数组。元素精确为 `{path,source}`，source 是无未配对代理项的字符串，以 UTF-8 字节替换完整文件；不得换行转换。path 必须精确命中 registry 从 Manifest 导出的 `editable_files`，不能重复；最多 64 个替换文件且所有替换源码原始字节合计 <=65536（仅统计 source 的 UTF-8，不统计请求封装）。空数组表示使用固定 Module 原始输入。允许空源码作为编译负例；不允许新增、删除、重命名文件。禁止编辑 `go.mod`、`go.sum`、测试、fixture、工具、依赖、recipe、provenance。未授权路径、重复 path、无效编码/类型和超限在创建 Worker 前拒绝。
- 请求拒绝未知字段、null、非对象、旧四字段对象及 `{request,source}` 旧封装。无效请求仅产生一个 failed 事件，不创建 Worker；统一错误事件定义见第 8 节。结构化请求非原始 JSONL；重复对象成员只能在原始序列化输入解析层检出。
- registry 从通过校验的 manifest 生成，编译进静态应用：固定 manifest URL 与 digest、module_path、editable_files、package/unit/target/check 标识集合、资源根和预算。不得从请求拼接路径或命令；Worker 必须重新核对固定 registry。只允许同一个完整 Module runner。
- 编辑替换只应用在一次性 Guest 的私有源码工作区。固定输入全部校验后复制；对编辑文件核验实际 UTF-8 字节、长度和摘要，再用 Go 1.27.4 对应可信解析/构建约束逻辑检查 package identity、build constraints、导入和不支持指令。不得改变 package 声明、活动文件选择、构建约束、固定依赖图或 test recipe；新增 import 只允许已经显式绑定在相应编译单元中的 provider，允许删除/不使用原 import。非法/不支持编辑按第 8 节映射；实际语法错误为 compile_error/COMPILE_SYNTAX（若在编译前可信解析时发现）或 COMPILE_EXIT（若由实际编译进程报告）。编辑内容不改变固定 Manifest、source provenance 或输入 artifact 摘要；另记录实际有效 Module 摘要。禁止因编辑重建外部依赖或接受用户指定 flags。此规则是初始受控多文件编辑能力，不承诺任意 Module/graph 编辑。
- 固定实验以 `editable_files:[]` 注册；可编辑实验以非空 allowlist 注册。errgroup 的 starter、解答与参考运行均由统一入口完成；默认 starter 可预期测试失败，参考解答可由 UI 提供经审核的固定替换文件，仍走完全相同编译路径。不得用预制实验二进制替代参考执行。

候选注册：`go-errgroup-cancellation/v2`（迁移旧教学行为，重新固定源码/依赖/fixture，实际 revision 由主线实施方核对）；`go-sqldb-stage-01-memory-kv/v1`（commit `66c799227429ca9b52a291413614dd8b79a61bf1`、tree `4a3f7dcdb7507084a399ca3450fa8b16367d4a0c`、tag `stage-01-memory-kv`）；`go-sqldb-stage-05-table/v1`（commit `7196d7fdfe513368f12ff87266100bc4945d2f73`、tree `aa947c406017d8fa637f31b5751331cdb3c1f998`、tag `stage-05-table`）。后两项未经 DBL-0 证据闭包和真实 Guest 验收不得标记 validated。初次 DBL revision 可为 v1；它是实验版本，不是旧 Runner 协议。

## 3. Manifest v2 字段契约

严格对象：下表所有字段必需；禁止未知字段、null、重复 JSON key、重复集合标识、隐式默认值和非规范整数。空集合用 []。任何可选的 `go.sum` 由文件目录显式决定，不用 null。所有 SHA-256 为 64 个小写十六进制字符；Git commit/tree 为 40 个小写十六进制字符；字节长度为非负安全整数。所有字符串必须是可打印 ASCII（0x20–0x7E，特定标识另有更严约束）；源码、fixture 和日志的内容不受 Manifest 字符范围限制。ASCII 限制是本 pilot 的明确选择；遇到需要 Unicode 路径的 module 应阻塞并演进 schema，不做 Unicode 归一化或静默重命名。

| 根字段 | 类型/约束 |
|---|---|
| schema_version | 整数 2 |
| editable_files | 已授权普通 Go 源文件的 path 集合；固定实验为 [] |
| canonicalization | 字符串 `FL-CJSON-1` |
| experiment, revision | 固定 registry 中精确值 |
| module_path | 来自固定 go.mod 的合法 Go module path |
| source | {repository, stage_tag, commit, tree, provenance_file} |
| toolchain | {version, language, target, goarm64, cgo_enabled, distribution_sha256, compiler_file, linker_file} |
| unkernel | {release, kernel_sha256, distribution_sha256} |
| artifact | {bytes, sha256, chunks:[{index,bytes,sha256}]} |
| files | 文件目录，元素 {path,bytes,sha256,role} |
| modules | 第三方模块，元素 {module_path,version,go_mod_sha256,source_sha256,provenance_file} |
| archives | 预构建 package archive，元素 {import_path,kind,module_path,version,file,imports} |
| packages | 原始 package，元素 {import_path,name,dir,go_files,test_files,xtest_files} |
| compile_units | 编译单元，元素 {id,kind,package,compiler_path,files,imports,importcfg} |
| test_targets | 每个需执行测试的 package，元素 {package,main_unit,linkcfg,checks} |
| limits | {memory_mib,cpus,timeout_ms,output_bytes,expanded_bytes} |

### 3.1 字段关联、路径和资源

- source.repository 为精确的 `owner/repo`，stage_tag 为经核验的冻结标签；非 Tag 实验使用空字符串并绑定固定 commit/tree（不可作为运行资源定位）；禁止以浮动 main/tag 代替 commit/tree。provenance_file 指向文件目录 role=provenance 的固定证据，记录 Tag 解引用、源码清单和排除原因、许可证/来源/依赖闭包、构建记录；生成时核验实际引用。
- toolchain.version=`go1.27.4`，language 为由已验证 go.mod 的 go 指令派生且受 Go 1.27.4 支持的 `go1.N`（如 go 指令带 patch，语言级别只取 major.minor），target=`linux/arm64`，goarm64=`v8.0`，cgo_enabled=false。distribution_sha256 为当前仓库固定 Go ARM64 tarball SHA-256 `3392582988a273a87ab5043ee1b2c9c17a2c3c00580bf9326c47a2e0aaaeac92`；compiler_file/linker_file 必须指向 role=tool 的不同文件，其各自原始字节 SHA-256 在 files 中绑定。该固定值来自 ForgeLab 构建脚本；本稿未重新下载上游 tarball。
- unkernel.release=`v0.3.0-261129-61519ce`，kernel_sha256=`041e9575851adc93bd7f3b99a7e5fb00cc94db88326bff521371262de22270e9`，distribution_sha256=`bc59260593b515412e072c9184256b758416d46c17f18609c5090019e2349f5c`（DBL-0 固定基线）。实际 kernel/SDK 静态资产受原有版本和完整性校验约束；不引入第二个后端。
- file.path 是制品内相对路径，长度 1–512 ASCII 字节；以 `/` 分隔非空段；各段只含 `[A-Za-z0-9._-]+`，禁止 `.`、`..`、绝对路径、反斜杠、冒号、百分号、NUL、控制符、段末点，禁止重复路径、文件/目录前缀冲突、ASCII 大小写折叠冲突。绝不清理后接受、URL 解码、替换斜杠、大小写折叠后接受或通过解压器跟随链接。package import path 合法性另按 Go path 规则及固定 root/标准库/模块归属核对，不用于宿主路径。
- `files.role` 只允许 `source|fixture|tool|archive|recipe|provenance`。source/fixture 位于 `src/`；module 根固定 `src`，有且仅有 `src/go.mod`（role=source）。package.dir 位于 src 下，root package 时为 `src`；所有 package 列出的文件都直接位于该 package.dir 下（不含子 package）。`go.mod`、可选 `go.sum`、支持/测试 fixture、原始活动 Go 文件都列出。recipe 位于 `recipe/`，tool 位于 `tool/`，archive 位于 `deps/`，provenance 位于 `provenance/`。文件原始字节不做 CRLF/UTF-8/末尾换行转换。归档不允许额外文件或未声明目录（目录仅允许是已声明文件的祖先）；只允许常规文件与必要目录，不允许符号链接、硬链接、设备、FIFO、稀疏文件、特殊元数据、路径覆盖或重复 tar entry。先安全枚举校验再有界释放，不能直接将未核验 tar 交给 Guest 解压。
- artifact 是一个按 registry 固定路径加载的 gzip/tar 输入制品；**不包含 Manifest 自身、registry 或运行结果**。chunks 由 index 确定拼接顺序，index 从 0 连续递增，无重复，每个 bytes>0；总和等于 artifact.bytes；单 chunk <=8 MiB、1–12 个 chunk、总压缩大小 <=96 MiB，沿用现有 pack 上限，固定相对资源名 `part-NN.bin` 由 index 生成。分别验证每个 chunk 与拼接原始字节摘要。解压后所有常规文件长度、路径及 digest 必须与 files 双向一一对应。禁止额外 trailing archive、未验证成员及多重 gzip member。 首个受控打包实现采用单 gzip member（flags=0、mtime=0）与 POSIX USTAR，仅常规文件和必要目录、普通权限、零 uid/gid/mtime、空 owner 名称，拒绝 PAX/GNU 扩展和特殊元数据。USTAR 无法表示的路径必须阻塞，不截断、不重命名。固定候选的 Go 标准库重新打包已实测通过；真实 G3 制品仍需兼容性验收。构建期产出应固定文件顺序、mtime=0、uid/gid=0、无用户名、无额外 gzip 文件名；artifact 摘要绑定实际压缩字节，不假定不同压缩器能生成相同字节。
- limits.memory_mib=768、cpus=1、output_bytes=65536、timeout_ms ∈[1000,120000]；请求 timeout 不得超过 registry/manifest 较小的上限；不自动提高既有预算。limits.expanded_bytes ≤ 256 MiB；sum(files.bytes) ≤ expanded_bytes；解压、输入/输出、工具中间文件、Guest memory 均要有界。建议原始 Manifest ≤256 KiB、深度 ≤24、files ≤4096、packages ≤256、compile_units ≤1024、test_targets ≤256、总 checks ≤512，单文件 ≤32 MiB。以上新静态上限是拟议保守值，不是实测；DBL-0/DBL-1 必须测量，超限阻塞，不能静默放宽。编辑替换的总 UTF-8 字节上限 64 KiB，与 96 MiB 固定压缩输入上限分开；替换后源码工作区仍受展开预算约束。editable_files 必须唯一且是 packages[*].go_files 的子集（最多 64）；其对应文件 role=source，不能是测试/recipe/fixture 或 go.mod/go.sum。
- modules 只列固定第三方 module，不列 main module 和标准库；模块版本不得为 latest、浮动 ref；固定 Go module 版本（含合法 pseudo-version）、module graph、go.mod/go.sum、源制品摘要、许可证/来源证明与 archive 绑定。Stage 01/05 当前没有 go.sum，未发现第三方模块，仍须用实际 Go 1.27.4 构建元数据核查，不能以缺少 go.sum 推断闭包完成。标准库 archives.kind=std，module_path=`std`，version=`go1.27.4`；第三方 kind=module，module_path/version 必须匹配 modules 条目且 import_path 属于其边界。archives.file 指向 role=archive 文件，archive 摘要即 files.sha256。archives.imports 是该 archive 的直接导入标识集合；每项必须指向已列 archive 或编译器 builtin `unsafe`，不得引用主模块 unit；外部 archive closure 也要无未绑定依赖及环（链接器隐含 runtime 根也显式绑定）。拒绝 C、动态加载、替换 archive 或宿主路径。

### 3.2 package、compile unit 与测试图

- packages.import_path 是唯一的原始 package 路径；name 是真实 Go package name，dir 与 module_path 的后缀一致；go_files、test_files、xtest_files 分别为活动普通文件、同包 `_test.go`、外部 package `_test.go` 的 path 集合。全部文件均在 files 中，且 role=source。冻结源码文件和 build tags 的选择由发布期固定 GOOS/GOARCH/GOARM64/CGO_ENABLED、固定 tags（pilot 无额外 tags）及 go list 记录核对；每个活动文件不得遗漏、重复分类或改名；非活动 Go 文件仍保留于固定清单并记录排除条件。fixture、go.mod 等不作为 compile 输入。
- compile_units 是显式 DAG。id 唯一，ASCII `[A-Za-z0-9_./:-]+`，不得用作文件路径；kind=`package|internal_test|external_test|testmain`，package 指向原始 package；compiler_path 绑定 Go compiler 的 `-p` 参数（普通 unit 等于 import_path、同包测试变体相同、外部测试变体通常为 import_path+`_test`、testmain 为 `main`，以 Go 1.27.4 原始 test recipe 的 package identity 为准）。每个 package 恰好一个普通 unit，files 恰好等于 go_files；有同包测试时建立 internal_test unit（包含普通文件和 test_files），有外部测试时建立 external_test unit（xtest_files）；测试变体的额外重编译依赖如出现，必须在 recipe 中显式绑定并扩展支持，不得将同一 import identity 的不同 archive 混入一个链接目标。testmain unit 由目标唯一引用，其 files 是固定生成 role=recipe 的源码。`files` 非空，普通/测试 unit 的源文件顺序是下文的 path 顺序；若实际 Go 1.27.4 recipe 需要额外顺序约束，必须证明与该顺序等价，否则阻塞并修订算法，不默默改序。
- compile_units.imports 元素严格为 `{import_path, provider, target}`；provider=`unit|archive|builtin`，target 分别是已列 unit.id、archive.import_path、固定 `unsafe`。每个 import_path 至多一个 provider；unit provider 的 compiler_path 与 import identity 一致（如需 Go 的 importmap 特殊映射，先扩展受审查 recipe，不静默推断）。不可自引用或环；同包测试变体不依赖自己或普通自身副本。unit id 的生成规则建议 `pkg:<import_path>`、`itest:<import_path>`、`xtest:<import_path>`、`main:<import_path>`；算法不依赖前缀推导可信关系，以显式 kind 和关联为准。importcfg 必须指向 role=recipe 的固定文件。
- test_targets.package 唯一且指向 packages；main_unit 是对应唯一 testmain；linkcfg 是 role=recipe 文件；checks 是非空的顶层测试名集合，`^Test[A-Za-z0-9_]+$`，由 Go 1.27.4 测试发现及经审核的 adapter 固定生成。每个有活动测试文件的 package 必须有目标；不得仅选几个方便的测试替代完整注册测试闭包。发现 TestMain/外部 tests/示例等特殊测试机制时须按真实 Go test 语义处理；若实现无法等价生成 recipe（如需 examples 支持），阻塞注册，不删测试。对同名测试用 `package::TestName` 作为全局 check ID；原始 package 内不得重名；子测试不计作独立顶层 check，但仍须完整执行，父测试失败不能通过。
- 拓扑排序：边从依赖指向使用者；Kahn 算法，每步在零入度的未处理 compile unit 中选择 ASCII 最小 id；无法处理全部 unit => dependency_error/CYCLE。测试目标按 package ASCII 升序；所有 package（包括不在某个 testmain 可达集的活动 package）必须先完成编译。所有 test targets 链接后再依次测试，首个硬失败停止后续未开始阶段，保留已确认结果。
- `importcfg`/`linkcfg` 在发布构建期用固定图生成，运行时重新生成相同字节并校验 files SHA-256，再提供给工具；固定根 `/tmp/forgelab/input/` 与 `/tmp/forgelab/out/`；预构建 archive 使用 `/tmp/forgelab/input/<file>`，unit 输出使用 `/tmp/forgelab/out/<SHA256(UTF-8(id))>.a`。每条 `packagefile <import_path>=<absolute_guest_path>\n` 按 import_path ASCII 升序，UTF-8、LF、无 BOM、无空行；空配置为零字节；unsafe 不产生 packagefile。compile importcfg 为该 unit 的直接绑定；linkcfg 为目标可达 unit 与 archive 传递闭包（含固定 runtime 链接根，排除 main unit 本身和 unsafe）；禁止对同一 compiler import identity 绑定多个不同 archive。linkcfg 字节与固定 digest 对不上，dependency_error/RECIPE_MISMATCH；原始配方文件字节损坏，artifact_error/FILE_DIGEST。不能将多 package 统一拼接到单一固定实验 importcfg。
- 版本化 testmain 生成器必须保留原始测试包身份、TestMain（若存在）、测试发现、内部/外部测试变体及 testing/internal/testdeps 语义；生成的源码直接绑定其文件 digest。发布构建可使用固定 Go 1.27.4 的 go list -deps -test -json / go test recipe 作开发对照；Guest 内必须真正执行 compile/link/test。Guest 固定 argv 与环境由统一构建器生成，不允许 manifest 传入任意 flags 或命令。普通/变体 compile 使用 -p、-lang=<toolchain.language>、-complete、-pack、-importcfg、固定 -o 和已排序文件；testmain 使用固定 recipe；link 使用 -importcfg、-buildmode=exe、-X testing.testBinary=1 和固定输出位置；实际参数须与 Go 1.27.4 的测试 recipe 等价，若工具需要额外受审核固定参数须先形成规范。生成物只写 Guest 临时目录。

## 4. FL-CJSON-1：规范化与摘要

这是为受限 schema 定义的确定性 JSON 子集，不宣称通用 JSON/JCS 实现。选择 ASCII 与无符号安全整数使 Python、JavaScript、Go 可独立实现，避免 Unicode/浮点和转义差异。

### 4.1 严格解析与校验（在摘要计算前）

1. 按原始字节上限读取，严格 UTF-8 解码（fatal，不能用替换字符）；拒绝 BOM、非 UTF-8、非 JSON、尾随第二个值、尾随逗号、注释、非法转义、非对象根。仅允许 JSON 的四种空白字节。深度/数量上限在解析时生效。
2. 在每个对象**解码成员名后**检测重复；如 `"schema_version"` 与 `"schema_versio\u006e"` 是重复键。不能先 JSON.parse 再查重复；Go/Python 默认 map 解析也不能无检测直接使用。拒绝未配对代理项；所有解码字符串必须是可打印 ASCII，且符合字段语法。数字 token 必须匹配 `0|[1-9][0-9]*` 且值 ≤9007199254740991；拒绝 `-0`、负数、小数、指数（包括数学值等于整数）、NaN、Infinity、前导零。布尔值仅允许 schema 明确声明的字段。null 全部禁止。
3. 按第 3 节严格校验完整字段、类型、枚举、标识、路径、预算与引用。**在排序之前**拒绝重复集合标识、重复路径、重复 import、重复 check、重复 chunk index。不要用去重消除非法输入。对缺失/错误依赖引用或环按第 8 节分类。可先完成结构/标识及预算校验并计算候选 digest，再核验其与 registry 一致；在固定 digest 匹配前不使用其中的任何资源路径启动构建。失败不得将候选 digest 当作已验证 digest。

### 4.2 集合顺序

规范化数组按下表排序；数组不是通用无序集合。若后续增加有序数组，必须显式定义保留顺序并变更 schema/算法版本。所有 ASCII 比较按无符号字节词典序（短前缀在前）；禁止 localeCompare、区域语言排序、路径标准化；index 按整数比较。

| 数组 | 排序键 |
|---|---|
| artifact.chunks | index（数值） |
| editable_files | 字符串值 |
| files | path |
| modules | module_path |
| archives | import_path |
| archives[*].imports | 字符串值 |
| packages | import_path |
| packages[*].go_files/test_files/xtest_files | 字符串值 |
| compile_units | id |
| compile_units[*].files | 字符串值 |
| compile_units[*].imports | import_path |
| test_targets | package |
| test_targets[*].checks | 字符串值 |

### 4.3 编码

- 对所有对象，键按解码后 ASCII 字节升序输出；每个对象使用 `{}` 与 `:`、`,`，不输出空白；数组使用 `[]` 与 `,`。递归序列化。
- 字符串使用双引号。只将双引号编码为 `\"`，反斜杠编码为 `\\`；其余可打印 ASCII 字节原样输出，包括 `/`、`<`、`>`、`&`。不采用 HTML-safe escape，不输出 `\u00xx`。已解析的转义等价形式规范化为相同字节。无符号整数按最短十进制，false/true 小写。
- 输出 UTF-8，无 BOM、无末尾换行。`manifest_sha256 = lowercase_hex(SHA256(canonical_utf8_bytes))`。**Manifest 不含自己的摘要字段。**registry 固定预期值是信任锚，不能在运行时从同一个未验证 Manifest 读取“预期摘要”。哈希验证只说明匹配已审核发行内容，不是签名或服务端可信证明。
- `artifact_sha256 = SHA256(完整压缩制品原始字节)`；每 chunk 与每 file 分别以原始字节计算 SHA-256；不做文本转换。`base_module_sha256 = SHA256(FL-CJSON-1 编码的 {module_path,files:[{path,bytes,sha256}...]})`，files 只包含 role=source 与 role=fixture，按 path 排序；该派生投影使用相同对象编码但不按完整 Manifest schema 校验。它标识固定源/fixture 字节及路径，不标识工具链；后者由完整 manifest digest 绑定。`effective_module_sha256` 使用同一投影，但用每个授权替换文件的实际 UTF-8 长度及 SHA-256 替换相应原始记录；其余文件不变。无编辑时两者完全相同。只有实际工作区核验成功才返回 effective 摘要，不把编辑后内容冒充冻结来源。
- 运行生成的每个 package archive 与每个 test binary 都对 Guest 实际生成原始字节计算 SHA-256。不得以宿主预制实验 archive 代替；不宣称 Go 二进制跨不同环境必然逐字节可重现，除非独立测量证明。Manifest、静态制品、配方的摘要是确定性验收门禁；运行生成物 digest 是当次证据。

仓库随本次文档 PR 固化 [基础 codec 与原始解析向量](vectors/canonical-vectors.json)、[Stage 05 历史行键向量](vectors/stage05-row-key-vectors.json) 和 [验证记录与完整向量导入门禁](vectors/VALIDATION.md)。独立评审包 ForgeLab-Unified-Runner-Contract-v2.zip 中另含 `vectors/manifest-fixture.json`、`vectors/manifest-fixture.canonical.json`（无末尾 LF）、`vectors/manifest-vectors.json`、`vectors/fixture-bundle.tar.gz` 及变体和对照脚本；这些文件尚未全部纳入仓库；完整原件迄今未恢复。G1 可导入原始固定字节并核验历史摘要，或按现行计划，对不可恢复部分采用独立构造、固定预期、明确覆盖及审查通过的新候选。新旧身份必须区分；候选须经过确切提交的普通审查及 CI 验收，不因测试数量或本说明而自动完成 G1。替代范围见 [G1 候选覆盖矩阵](vectors/g1-replacement-coverage.md)。合成 archive/tool 内容不可执行，禁止注册或进入运行分发目录。固定样例不证明真实编译执行。

## 5. 发布构建与离线运行的验证顺序

### 发布构建/注册门禁（允许受控联网，不属于用户执行）

1. 对 Tag 来源重新解析冻结 Tag（annotated tag 必须解引用至 commit）；无 Tag 的来源直接核验固定 commit/tree。验证精确 commit/tree，并核查固定历史 PR、Go 1.27.4 构建环境、完整源码目录、许可来源记录。技术身份或输入漂移阻塞制品生成；绝不移动冻结 tag。DBL-0 和其他实验 provenance 证据记录应明确实际命令、commit/tree、来源许可、检查清单、go list、native test/race/vet 结果及未测项目。
2. 从固定 Git tree 生成完整 module inventory（含文件内容与排除说明）；验证所有活动 packages、测试变体、依赖模块及 archive closure；Go 版本/目标架构与实际 archive export data 兼容。标准库/外部依赖预制允许，模块自身所有活动 package 不得预制替代 Guest compile。
3. 固定 testmain、importcfg、linkcfg、历史 fixtures、工具与依赖文件；按目录生成制品并逐项校验；先算 artifact/chunks，再构造并规范化 Manifest，再算 manifest_sha256，最后生成 registry 与静态 release/offline cache 索引。禁止自引用哈希环。
4. 核对完整固定源码、依赖和对应实验技术门禁（DBL 还须 DBL-0），保留许可证及对应源码分发风险记录。冻结标签缺 LICENSE；不能把主线后来加入的 MIT 文件冒充冻结树文件，应以 go-sqldb PR #24 / `513ba4e` 作为许可 provenance。按 [2026-12-09 负责人许可决议](../../docs/audits/g2-owner-license-policy-20261209.md)，ForgeLab 自有源码许可声明为 GPLv3 与 AGPLv3，许可法律审批不构成独立内部技术或发布门禁；技术输入未核验仍不得注册为 validated。第三方声明与历史证据不得改写。

### 用户离线运行（固定 registry，无远程 Tag/Go proxy）

1. 请求校验与单活动运行门禁；发 queued/running；宿主单调时钟开始 deadline。检查 AbortSignal。启动专用 Worker。
2. 从当前发行同源静态资源/本地已验证缓存读取 raw Manifest；严格解析并核对固定 digest、schema_version、experiment/revision、module_path、预期集合（含 editable_files）、source commit/tree 证据与预算。**不重新访问 GitHub。**远程 Tag 漂移只能在后续发布/审核时发现；旧离线包仍执行已固定的 commit/tree，不能自动切换。
3. 在结构/预算及 Registry 身份验证成功之后，验证 chunks、整个制品、压缩/展开预算与 archive/file 清单，再验证依赖图及配方。当前数据组件的运行时接线顺序为 verifyBinding → verifyArtifact；verifyBinding 返回的是已绑定身份而非已验证制品，诊断用 manifestCandidate/order 不得作为执行许可。只有 verifyArtifact 完整成功才可使用其文件副本及固定编译顺序；后续实际 Guest 工作区和工具链核验仍必需。核验工具、依赖、配方和 kernel。缓存不能跨 revision 拼接；缺失/篡改失败关闭，不自动在线下载依赖或切换后端。
4. 创建 768 MiB、单 vCPU 的一次性 Unkernel Guest，不挂载宿主任意目录；仅固定只读 mount。安全重建 `/tmp/forgelab/input`，核对实际 Guest 文件字节，单独建立 `/tmp/forgelab/out` 与每次运行独立临时数据库路径。实际 compile/link `-V=full`、目标及依赖对象兼容性必须验证；编译命令只能来自固定 recipe。在私有工作区应用请求 edits，核验实际 effective 文件字节、路径、构建约束和 import 绑定，生成 effective_module_sha256；超预算或非法编辑按第 8 节失败。不得修改已验证的原始输入制品。固定 LANG=C、LC_ALL=C、TZ=UTC、GOMAXPROCS=1、GOOS=linux、GOARCH=arm64、GOARM64=v8.0、CGO_ENABLED=0；无代理、无用户 env。
5. 按确定性 DAG 真实编译全部 compile units，逐一记录状态、实际 exit code、生成 archive digest；再按 test target 顺序链接，记录实际 exit code 和 binary digest。再执行注册测试程序，cwd 指向对应原始 package.dir（Guest 内，必要的 fixture 只读可见），固定 `-test.v -test.count=1 -test.timeout=0`；完整注册测试执行，宿主 deadline 负责整体限制。测试输出和所有 compile/link 日志共享 64 KiB 上限，保留前 64 KiB 原始合并字节并继续排空 stdout/stderr；ENOBUFS/任何丢失均标记截断。不得因日志溢出留出未回收进程。测试过程的可写临时路径只在 Guest 内。
6. 正常结束先 `vm.stop()` 成功，再由 host `worker.terminate()` 调用成功，最后发唯一终态。异常/取消/deadline 由 host 终止 Worker，Guest 正常停止可能未确认；浏览器无 Worker join，不能宣称 OS 物理资源释放已测得。新运行必须创建新 Worker/Guest，不复用失败/取消的 workspace。

## 6. 统一事件与结果结构

有效请求依次产生 `queued`、`running`、一个 terminal，事件包含 `{contract_version,run_id,experiment,revision,state,message}`，仅终态含 `result`。无效请求为一个 `failed` 事件（关联字段能解析则回填，否则空字符串，contract_version 为当前 2），附 `error:{reason:"request_error",error_code:<稳定码>}`，无 result。进度消息不是公共生命周期事件。已受理请求不存在第二套结果 envelope。终态状态为 succeeded/failed/timeout/cancelled。

result 必需公共字段：`reason,duration_ms,exit_code,toolchain_verified,compile_units,test_binaries,checks,cleanup,output,output_truncated,resource_measurements`。失败另有 failure_phase/error_code；其他字段遵循下表存在条件。duration_ms 是从 running 到终态的宿主单调时钟观测毫秒。

| 字段 | 类型、存在条件与语义 |
|---|---|
| manifest_sha256 | 仅严格 Manifest 与 registry digest 核验通过后出现 |
| module_path, source, toolchain, unkernel | 与 manifest_sha256 同时出现；source={repository,stage_tag,commit,tree}，toolchain={version,language,target,goarm64,cgo_enabled,distribution_sha256}，unkernel={release,kernel_sha256,distribution_sha256}；声明是固定 provenance，不冒充实际工具验证 |
| artifact_sha256 | 完整固定输入压缩制品核验后出现，始终指输入制品，绝不指生成的二进制 |
| base_module_sha256 | 原始 source/fixture 全部核验后出现 |
| effective_module_sha256 | 实际 Guest 源码工作区全部核验及授权编辑检查后出现；无编辑等于 base_module_sha256 |
| toolchain_verified | 必需 boolean；实际 Guest 工具版本/目标/固定依赖通过验证才 true，未验证 false |
| compile_units | 必需数组，每个 registry unit 恰一条 `{id,state,exit_code}`；按 id 排序；state=`not_run|compiled|failed|interrupted`；仅成功编译且已校验生成 archive 字节时另有 `sha256`。不记录预制依赖的生成摘要；package 状态由其 units 推导，不重复存储 |
| test_binaries | 必需数组，每个 registry target 恰一条 `{package,link_state,link_exit_code,test_state,test_exit_code}`；排序 package；link_state=`not_run|linked|failed|interrupted`，test_state=`not_run|passed|failed|interrupted`；仅成功链接且实际生成二进制 hash 已确认时另有 `sha256`。单个与多个目标始终采用同一数组，不设单目标摘要别名 |
| checks | 必需 `{name,state}` 数组；name=`<package import_path>::<TestName>`，registry 每项恰一条，按 name 排序；state=`passed|failed|skipped|not_run|invalid`；重复证据 invalid |
| cleanup | 必需 `{guest_stop,worker_terminate}`；guest_stop=`not_started|stopped|failed|unconfirmed`，worker_terminate=`not_created|called|failed`；called 表示 API 调用成功而非 OS 回收证明 |
| failure_phase/error_code | 非成功终态必需；见第 8 节；成功省略 |
| cause_reason | 仅显式清理失败覆盖原 reason 时存在；保留原 reason |
| resource_measurements | 必需 `{guest_memory_budget_mib,cpus,output_bytes,peak_guest_memory_bytes}`；前两项为预算，output_bytes 为实际保留的原始字节数 0–65536；峰值不可测为 null |

所有已观测进程退出码是实际正常退出 0 或正整数，信号退出 -1，未启动或未确认退出为 null；不能用合成数字冒充进程退出。若编译/链接退出 0 但生成物/hash 不完整，对应 state=failed，exit_code=0，sha256 省略。`result.exit_code` 仅指最后一个已确认退出的测试进程，无测试退出则 null；细分退出码保留在 unit/target。测试失败后停止后续目标；清理失败、证据失败可能在 exit_code=0 时发生。

初始化全部固定 unit/target/check 为 not_run；只有 host 验证过的阶段证据可更新状态。若强制结束前未收到完整阶段证据，保守保留 not_run/无 digest；确认开始但未退出用 interrupted。未知字段、未知 reason、集合/身份/摘要/状态逻辑矛盾、非法 Worker 消息均失败关闭。不存在旧 `source_sha256`、`package_artifact_sha256`、`test_binary_sha256` 或按 profile 解释字段的规则。

## 7. 验收证据与成功判定

不能仅信任 Worker 自报 `accepted`。Worker 仅使用统一内部执行完成标记 `executed`（不作为公共 reason）；宿主按固定 registry 和已验证 manifest 结果重算。

- 测试日志按 target 串行采集，与 compile/link 日志区分。Worker 内部结果必须包含最大 64 KiB 的原始合并 bytes 与每个 test target 的 `[start,end)` 原始字节范围，host 验证范围不重叠、按测试执行顺序、在保留边界内、对应已开始 target；对同一 bytes 解码公共 output 和每个测试片段（UTF-8 修复）。该内部传输字段不增加公共请求字段。宿主只在各自测试片段内解析精确顶层 `--- PASS|FAIL|SKIP: TestName (...)` 行（允许 CRLF/LF，子测试不独立计数）；不能从编译诊断或其他 package 的日志补齐 checks；重复、缺失、SKIP、FAIL、异常范围或截断不能成功。未注册顶层测试输出作为测试发现/recipe 不一致，incomplete_acceptance。日志可被用户设备/代码伪造，仍只用于本地学习证据。
- 成功必须同时满足：固定 manifest、source/fixture、完整 artifact 及 effective_module_sha256 已核验；实际工具链/架构/依赖验证；所有 compile unit 已 compiled、exit=0 且 digest 完整，所有活动 package 均由其 units 完成；每个 test target 已 linked 且 link_exit_code=0、binary digest 存在、test_state=passed、test_exit_code=0；每个注册 check 恰好一次 PASS；output_truncated=false；guest_stop=stopped、worker_terminate=called；交付前未观察到 cancellation/deadline。成功唯一映射 `state=succeeded, reason=accepted, exit_code=0`。没有实际启动测试程序或 checks 为空不能成功。
- 任何证据不完整、身份/摘要不一致或出现未知内部消息都失败关闭。host 必须验证数组集合与 registry 一一对应、聚合 package 状态、每个生成物摘要的存在条件、exit code 和 cleanup 的逻辑一致性，不沿用旧固定 CHECKS 判定。host 的终态交付仍要求终止 Worker，不能直接转发 Guest 自称成功。

## 8. 统一错误映射与优先级

公共 state 仍只有 queued/running/succeeded/failed/timeout/cancelled。新增项是 **result.reason**，不是 state。无效请求只有 failed 事件及 request_error，没有 result。稳定 request error_code：REQUEST_SCHEMA、CONTRACT_VERSION、UNKNOWN_EXPERIMENT、TIMEOUT_LIMIT、EDIT_PATH、EDIT_DUPLICATE、EDIT_LIMIT、RUN_BUSY（按请求结构/版本→registry→预算→edit 路径与集合→活动运行顺序判定）。下表为拟议稳定错误细分；相同阶段的失败保留可机读 reason 与 error_code，message 只作日志。若多个输入同时非法，按结构/预算校验 → registry digest/身份 → artifact 外层校验 → 文件/依赖校验 → Guest/compile/link/test/acceptance 顺序，先观察到的失败；单个集合内部按 canonical key 顺序定位。fixture 负向验证应只注入一个故障，测试更深层错误时必须更新外层 fixture 摘要/registry 的测试专用绑定，不能关闭真实验证。

| 触发条件 | state / reason | failure_phase / error_code |
|---|---|---|
| raw Manifest 缺失、过大、非法 UTF-8/JSON、BOM、重复键、非法数字 | failed / manifest_error | manifest / MANIFEST_UNAVAILABLE、MANIFEST_SIZE、MANIFEST_ENCODING、JSON_SYNTAX、DUPLICATE_KEY、INVALID_NUMBER（按实际） |
| schema/未知字段/类型/路径/重复项/预算错误 | failed / manifest_error | manifest / SCHEMA、PATH、DUPLICATE_ID、LIMIT |
| manifest canonical digest 与 registry 不同 | failed / manifest_error | manifest / MANIFEST_DIGEST |
| schema/experiment/revision/source/toolchain/target 声明与固定值不一致 | failed / manifest_error | manifest / BINDING_MISMATCH |
| 发布时 Tag/commit/tree/源码清单漂移 | 制品门禁失败，不创建用户 run；若导入固定 provenance 与绑定不一致则 failed / manifest_error | manifest / PROVENANCE_MISMATCH |
| chunk 或 bundle 缺失、大小/摘要不符 | failed / artifact_error | artifact / ARTIFACT_UNAVAILABLE、ARTIFACT_SIZE、ARTIFACT_DIGEST |
| 非法 tar member、额外文件、文件缺失、展开超限 | failed / artifact_error | artifact / ARCHIVE_LAYOUT、FILE_MISSING、EXPANDED_LIMIT |
| 普通 source/fixture/tool/recipe/provenance 原始字节不符 | failed / artifact_error | artifact / FILE_DIGEST |
| 外层已通过但依赖 archive 缺失/摘要不符或版本/目标不兼容 | failed / dependency_error | dependency / ARCHIVE_MISSING、ARCHIVE_DIGEST、ARCHIVE_INCOMPATIBLE |
| 未绑定 import/循环/不同 archive 对同一链接 identity/配方重生成不符 | failed / dependency_error | dependency / IMPORT_UNBOUND、CYCLE、LINK_IDENTITY_CONFLICT、RECIPE_MISMATCH |
| 实际 Guest 工具版本不符或无法确认工具目标 | failed / dependency_error | dependency / TOOLCHAIN_MISMATCH |
| JSPI、kernel/Guest 启动、测试进程无法 spawn | failed / start_error | guest_start / GUEST_START 或 test / TEST_START（kernel 摘要不符仍 artifact_error） |
| 编辑实际字节核验失败、非法 package/build constraint 或超展开预算 | failed / compile_error | compile / EDIT_CONTENT、EDIT_CONSTRAINT、EDIT_EXPANDED_LIMIT |
| 编辑引入未绑定 import | failed / dependency_error | dependency / IMPORT_UNBOUND |
| 编译前可信源码解析发现语法错误 | failed / compile_error | compile / COMPILE_SYNTAX |
| compile 非零/信号/无法执行/生成物或 hash 缺失 | failed / compile_error | compile / COMPILE_EXIT、COMPILE_START、COMPILE_ARTIFACT |
| link 非零/信号/无法执行/生成物或 hash 缺失 | failed / link_error | link / LINK_EXIT、LINK_START、LINK_ARTIFACT |
| 已启动的测试实际非零退出/信号 | failed / test_error | test / TEST_EXIT、TEST_SIGNAL |
| Worker 丢失、guest ended 未给出真实退出、非法/矛盾结果消息 | failed / process_error | worker / WORKER_LOST、RESULT_INVALID 或 test / TEST_RESULT_LOST |
| 所有必要退出为零但缺失/重复/SKIP/FAIL/陌生 check 或日志截断 | failed / incomplete_acceptance | acceptance / CHECK_EVIDENCE 或 OUTPUT_TRUNCATED（截断优先） |
| 观察到 AbortSignal | cancelled / cancelled | cancel / ABORTED |
| 观察到 deadline | timeout / deadline_exceeded | deadline / DEADLINE |
| 显式 Guest stop 或 Worker terminate 调用失败 | failed / cleanup_error | cleanup / GUEST_STOP、WORKER_TERMINATE |
| 完整成功 | succeeded / accepted | 不含 failure_phase/error_code |

说明：bundle 外层不符先归 artifact_error；只有外层匹配、深入检查时发现依赖 archive 问题才归 dependency_error。已声明但缺失的普通文件归 artifact_error；Manifest 自己漏列必需文件/重复路径归 manifest_error。错误 package 声明在结构/绑定核查时归 manifest_error，固定源码真实编译出错归 compile_error。实际 OOM/进程终止必须按可观察阶段和退出证据分类，不虚构专用 OOM 证据。超出声明预算在启动前归 manifest_error；实际输入制品超限归 artifact_error；运行 deadline 归 timeout。

终态优先规则：

1. 无效请求在 lifecycle 前拒绝；有效请求由 host 单一 terminal latch 串行决定终态。host 在接收结果/进度、处理错误或 timer 时先检查已观察的 AbortSignal 和 deadline；同一观察点同时满足时 cancel 优先（统一规范固定的检查顺序），已锁定终态不被迟到事件修改。
2. 先观察到的 cancel/deadline 优先于尚未被接受的正常/失败 Worker 结果；正常终态必须完成 Guest stop。显式清理失败（正常结果中已观测的 Guest stop 失败或 host terminate 抛错）覆盖拟交付终态为 failed/cleanup_error；保留原 reason 为 cause_reason（若同时两项清理失败，error_code=WORKER_TERMINATE，cleanup 两项均 failed）。未观察到 Guest stop 的强制结束只记录 unconfirmed，不能凭空判 cleanup_error。
3. 无已观察 cancel/deadline 时，保留实际阶段首个硬失败；真实非零测试退出优先于缺少 PASS/截断。若所有硬阶段成功但证据不完备，归 incomplete_acceptance。最后才允许 accepted。异常路径不得为了补日志启动第二个 Worker 或退回宿主。

## 9. 单版本切换、缓存与历史数据

- 这是有意破坏性替换，不做旧协议双读双写、兼容转换、特征开关、双 registry 或 fallback。`contract_version=2`、`schema_version=2` 与 `FL-CJSON-1` 是新唯一身份；不支持的版本一律拒绝，不能自动转换旧运行结果。
- 已登记实验 revision 与 manifest digest 不可在同一发行身份中重绑。源码、工具、配方、依赖、预算、fixture、授权编辑范围及 checks 改变即生成新 manifest digest；已发行实验须新 revision。旧 errgroup/v1 退役并以重新验收的新版 revision 替换；未发行 DBL 可用初始 revision。冻结 go-sqldb 标签不动。
- 静态缓存使用完整发行身份+contract_version+experiment/revision+manifest_sha256+artifact_sha256+toolchain/unkernel；旧 Service Worker/缓存只作为待回收历史数据，禁止混用。完成受控整体更新，若新资源缺失或验证失败则拒绝运行，不从旧版本补资源。旧历史结果可只读导出/展示原始记录并标识历史，不进入当前验收，不合成摘要；旧用户草稿不得无声删除，可导出为文件，由用户在新 allowlist 下显式重新导入。不实现旧 Runner 或旧协议解析器来维持运行。
- Python 与 JavaScript 等独立实现验证相同固定字节和 SHA-256；Go 若参与 provenance 也按同向量，不以默认 map/json.Marshal 替代严格解析/编码。任何未来破坏性升级同样只保留一个活动规范，是否需要历史兼容届时另行评审。

## 10. 固定测试向量、历史数据库证据和验收矩阵

仓库中的固定 JSON 及独立评审包中的 JSON 的 expected 值为固定规范输入，不在测试时从被测实现生成。每个向量明确层级：canonical-only、manifest admission（使用独立测试 registry）、artifact/graph、result mapping、database history。原始 JSON 负例必须保留原始字符串（或 raw hex），不能先用普通 JSON parser 转为对象。规范化测试应同时比较 canonical bytes 的逐字节值与 SHA-256，不只比较哈希。

1. 正向：字段顺序/空白/转义/集合顺序置换不改变 canonical bytes；文件原始内容（包括换行）变化改变 file digest、module digest 和 manifest digest；fixture 中两个 package 同名 TestValue 必须形成不同全局 check ID。artifact chunk 顺序按 index 复原。全量测试同时验证 package DAG 的确定性拓扑顺序。合成 fixtures 只用于算法、结构和映射；不得当作真实 Go toolchain 或依赖 archives。
2. 负向：重复键（含转义等价）、未知字段/缺字段、BOM/坏 UTF-8、数字指数/小数/-0/越界、绝对路径/逃逸/反斜杠/大小写碰撞/重复 path、重复 import/package/check、graph cycle/未绑定 import、错误声明目标/版本、digest 错误、chunk 缺失、archive traversal/extra/missing、source/依赖 archive tamper、recipe mismatch、compile/link/test 非零、输出超限、缺/重复/SKIP/FAIL checks、跨 package 错配、Worker loss、cleanup failure、cancel/deadline 及冲突、独立重跑。错误映射向量包含更深层故障的外层前提。合成测试不代替真实故障注入。
3. Stage 01：保留原始 TestMemoryCRUDCopiesData、TestMemoryScanIsSortedAndBounded（[固定源码](https://github.com/bruceblink/go-sqldb/blob/66c799227429ca9b52a291413614dd8b79a61bf1/stages/stage01/kv/store_test.go)），补齐冻结 API 实际语义对应的 adapter checks，不能把未实现语义误写为已支持（例如重复 Set 行为应核对真实 API，不能要求错误码与覆盖语义冲突）。检查 key/value 复制、排序和范围、覆盖/删除/不存在行为。真实完整 module 编译与执行，不强加多 package。
4. Stage 05：原始全部活动 packages 及 tests，覆盖 codec、table、依赖阶段及历史兼容。历史固定来源：go-sqldb [PR #19](https://github.com/bruceblink/go-sqldb/pull/19) merge `28a7f7cac901a5a1837a9d04989c61778ddea09e`（原始长度/未变换 int64 key）；[PR #20](https://github.com/bruceblink/go-sqldb/pull/20) merge `87c5e1b40bfcfed0658e2b63b303c7168ad17428`（int64 sign bit flip/ordered bytes）；冻结 [rowkey_compat_test.go](https://github.com/bruceblink/go-sqldb/blob/7196d7fdfe513368f12ff87266100bc4945d2f73/stages/stage05/table/rowkey_compat_test.go) 固定三代 key suffix；[history_check.go](https://github.com/bruceblink/go-sqldb/blob/7196d7fdfe513368f12ff87266100bc4945d2f73/stages/stage05/testdata/history_check.go) 历史 fixture 验证脚手架。此次核对源码和 PR patch；未生成/执行历史 WAL，不能声称已完成外部二进制 fixture 证据。
5. Stage 05 历史行键三代固定向量见 `vectors/stage05-row-key-vectors.json`；整数使用十进制字符串保留 int64 精度。PR #19 长度前缀、PR #20 ordered 与 v2 的相同编码 suffix 通过物理 `/row/v2/` 区分；旧物理键存在跨代 Int64 alias，不能用“重新编码后命中”代替行身份检查。用 PR #19/#20 固定提交分别生成历史 WAL 原始字节并固定 SHA-256、生成命令、工具链和来源（开发构建可使用原生 Go 作为 fixture 生成器；用户验收必须 Guest）。将 fixture 复制到每次 Guest 私有临时目录，分别执行 reopen/CRUD/重复主键/冲突/损坏/跨 handle 并发验证；同 Guest 内 reopen 和 fresh Guest 读取固定 fixture 是不同测试；都不是物理崩溃耐久性证明。不得使用当前被测编码器生成历史预期或仅使用本稿的十六进制 suffix 代替历史 WAL。
6. errgroup 迁移：统一请求/Manifest/结果；starter 预期失败、正确解答成功、语法错误失败、完整 module 与固定依赖编译、取消/超时/重跑。旧四字段请求与 `{request,source}` 必须被拒绝；旧验收数字只作历史基线，不能算作新版通过。固定实验拒绝任何 edits；可编辑实验验证多个授权文件、重复路径/未授权/超限/未声明 import、实际 digest 改变、空 edits 等价及编辑不篡改原始 bundle。禁止注册旧 fixture.test 执行模式。
7. 真实 Browser Runtime：迁移 errgroup 与两个 stage 各自完整 module compile/link/test、实际工具链、资源/时间测量；至少一套独立多 package、多文件、同包/外包测试（固定 synthetic **真实 Go** 样例，另于本稿非执行占位 bundle）；实际失败注入与 worker 重建；离线冷/热缓存且无动态依赖网络；记录 Chromium/环境、版本、commit、命令、artifact/manifest/test binary digest、结果和失败日志。未执行不计通过。Stage 02–04 不单独注册，Stage 06+ 不进入实现；Stage 05 依赖前序 package 的完整编译与测试是其 module 闭包，不等同推进 DBL-2。

## 11. 协同开发与唯一 Runner 替换门禁

2026-12-10 负责人新决议：dot 仅为协同开发者，当前主线开发会话负责实施、验收、审查与合并。原 dot 独占写入安排不再生效，实施无需等待 dot 接收回执或其私有工作树状态。以 [现行开发计划第 5 节](../../DEVELOPMENT_PLAN.md#5-交付与状态纪律) 和 [Issue #46 负责人决议](https://github.com/bruceblink/forgelab/issues/46#issuecomment-7576813114) 为研发责任依据。WIP=1 指唯一活动主线实施主题和集成 PR；协调实际重叠修改，不建立竞争性 Runner、第二执行后端或平行协议。本次责任调整不改变任何请求、Manifest、Registry、执行语义、环境锁、资源预算或技术验收门禁。

| 顺序 | 工作 | 完成条件 |
|---|---|---|
| G0 | 核对最新 main、现有协同任务及基准差异 | 不重复 PR #24；确认当前独立研发环境与任务所有权 |
| G1 | 冻结唯一契约、统一 schema 与向量 | 唯一 `runner/contract/contract.md`；删重复规范；完整 schema、原始固定向量或经审查的独立替代候选，跨语言字节/摘要一致，拒绝旧契约；新 API/错误语义无别名（文档对齐不等于 G1 已通过） |
| G2 | 完成 DBL-0 与 errgroup provenance | 固定 commit/tree、工具链、真实 native 对照、源码/依赖闭包、历史 WAL/hex 证据；技术不足阻塞注册，许可和分发法律风险记录在 provenance |
| G3 | 通用制品与构建图生成器 | 全量 module inventory、变体/依赖图、testmain/配方、bundle、registry；固定和 editable 实验只数据差异 |
| G4 | 重构唯一 Runner | 一条 host/Worker/Guest pipeline；删除固定二进制/单文件/旧消息分支、固定 ID/CHECKS 和重复结果映射；编辑仅授权替换；旧 API 拒绝 |
| G5 | 重新验收全部首批实验 | errgroup、Stage 01、Stage 05 与真实多包测试样例；断网、失败注入、超时/取消、资源、缓存切换、编辑与重新运行均有真实证据 |
| G6 | 原子替换审查 | 提交完整 diff、测试命令/CI、失败/未测项、资源边界；检索无活跃旧路径/旧 contract 引用；运行时代码按后续授权及门禁推送/合并；未经授权不部署、发布或改 tag |

不将本稿、Issue 或交接消息视为实际协同任务回执，也不以缺少 dot 回执阻塞主线实施。实现应按可审查步骤推进，但不得发布新旧混合版本。旧运行结果和历史设计仅作为只读工程证据，不构成当前规范。

待核验与设计选择：ASCII 限制、静态上限、每 package 独立 test binary、固定 recipe 参数、测试日志范围传输和特殊 Go 构建特性限制是统一设计决议；具体 Go 1.27.4 测试 recipe、Guest 资源、历史 WAL 字节与许可结论须实证。若真实 stage 需要额外功能，提交契约修订而非静默跳过。历史设计对齐记录不表示新运行时已经实现；研发责任调整也不构成技术验收。
