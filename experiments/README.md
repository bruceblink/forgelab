# Experiments

实验定义行为契约、教学源码、参考实现和可执行验收测试。ForgeLab 用户侧仅由浏览器中的 Unkernel 执行。现行目标为 [统一 Runner Contract](../runner/contract/contract.md)，活动顺序仅见 [开发计划](../DEVELOPMENT_PLAN.md)。

历史 `go-errgroup-cancellation/v1` 通过的 Chromium 验收只作旧实现记录。首批 v2 四实验（含 DBL Stage 01/05）已完成 [G5 技术退出](https://github.com/bruceblink/forgelab/pull/66#issuecomment-7668655191)。Stage 02–04 尚未独立注册。开发期原生 Go test/race 只是对照，不是用户后端。

## G6.1 声明式注册候选

[product-registry.json](product-registry.json) 以有序数据声明实验 ID/revision、固定源码身份、授权编辑、已审核候选证据引用及展示元数据。构建期解析器校验后仍由既有暂存/安装流程生成并比较唯一运行时 Registry；声明文件不是浏览器执行许可，不从用户输入或网络动态注册。首批四个实验的已有 Registry 项身份必须保持一致；新增候选由原始暂存器生成完整新 Registry，不能手工改写。sample-summary v2 属于 G6 独立产品候选，准确 PR/main 完整 CI 通过之前不视为正式注册。G6 尚未冻结；新增实验仍须完成统一源码准入、真实 Guest 及全量 CI，不以声明修改替代证据。

## G6 来源清单绑定候选

产品声明 schema_version 2 增加必需 source_inventory：record 为 docs/audits 下的受限相对 JSON 路径，sha256 为原始文件字节摘要。JS 声明解析、Python Builder 及产品 Manifest 的 provenance/origin.json 描述符使用同一身份；真实制品校验继续验证实际文件字节。历史审计文件不重写。拒绝路径越界、符号链接、摘要不符及固定数据库来源身份不符。两种历史本地 module 仍由现有适配路径材料化；本增量不宣称任意新 module 准入已通用化。

## G6 材料化与固定依赖声明候选

内部产品声明 schema_version 3 增加 materialization（受限类型和本地 module_root）及 dependencies（module_path/version/原始 ZIP SHA-256）。产品 Builder 遍历审核声明，而非固定本地实验 ID；保留历史 G3/G5 私有回放。repo-module 允许 experiments/ 或 runner/contract/fixtures/ 下固定、无符号链接的完整模块目录；旧独立模块记录以准确历史摘要、来源和路径绑定，新固定本地记录使用 forgelab-reviewed-local-module-v1，字段 format/source/module_root/inventory，其中 inventory 为现有 Module Graph descriptor。新记录的历史 Git commit/tree 及原始字节须由准入审查独立核实。历史 errgroup 转换仍是受限兼容类型，数据库 checkout 仍沿既有固定来源准入。当前新本地模块仅固定不可编辑。

Builder 依赖输入为精确 (module_path, version) 到归档路径的映射，拒绝缺失/额外/冲突或摘要变化；Module Builder 保留 ZIP/go.sum/vendor 完整校验，暂存时核对实际 Manifest 依赖集合。现行 x/sync positional 入口仍是历史回放和现有 shell/notice 兼容适配器；依赖下载、许可证与静态分发尚未通用化。此增量不新增正式实验、不改变现有四候选身份。

## G6 声明式依赖获取候选

产品构建通过 runner/builder/dependency_acquisition.py 获取唯一已审核声明中的固定模块/version/SHA-256 集合。只允许固定 HTTPS Go proxy 路径，禁止版本解析和任意下载 URL。FORGELAB_DEPENDENCY_ARCHIVES 指定完整本地归档目录，文件名为 module@version 的 SHA-256 加 .zip；历史 FORGELAB_X_SYNC_ARCHIVE 仅用于既有 x/sync 身份，两种覆盖不可混用。Builder 和安装器重新核验集合及摘要，保留 go.sum/vendor 检查。现有 notices 格式仍只接受既有依赖，新增依赖的静态分发需另行验收。

## Runner notices 分发声明（G6 候选）

[runner-notices.json](runner-notices.json) 是分发元数据，不是第二套执行注册表。固定 Go 归档与环境锁一致；全部已审核依赖精确匹配产品声明中的 module/version/SHA-256，每个归档须提供受审核的原始许可证文件。外部源码许可声明覆盖完整固定 commit 集合，后置许可来源及原字节/Git blob 独立验证。安装器与静态验证器使用同一解析器；缺失、额外、重复、篡改及非法路径均拒绝。现有 notice 字节不变，opensource.txt 所需链接按声明验证。新增模块的源索引生成、真实 Git 来源和 Guest 验收仍是 G6 后续事项。本声明不代表法律合规审批或部署授权。

## 完整产品源码索引（G6 候选）

受信任安装器调用 scripts/product-source-index.mjs，从审核产品与分发声明、冻结环境锁及 Unkernel 来源记录确定性生成 web/public/opensource.txt（忽略的生成输出），不再维护手工实验清单。产品声明 schema_version 4 为固定 historical-errgroup 适配器声明 origin_root；Builder 核对实际历史路径，普通 repo-module 使用已声明的 module_root。索引覆盖完整有序产品集合及精确源码、候选摘要、依赖归档、许可证和上游引用。静态验证器校验生成文本完整字节、实际编译 Registry 与真实 runner 身份；不接受历史或篡改的索引。构建或预览前先按部署手册生成产品资产。此索引不是对应源码义务完成证明，独立 Git 来源与新增实验的真实验收仍待完成。

## 平台冻结后的实验准入

CORE_FROZEN 后，日常 PR 只扩展实验及其声明式注册数据，不改共享构建器、Runner、协议、平台依赖、UI 框架、资源预算、存储或部署配置。所有实验使用 [冻结环境锁](../runner/platform-environment.lock.json)；不得为新实验引入运行时 fallback 或专用执行器。

每个实验须提供：

1. 唯一 ID/revision、学习目标、问题说明和行为契约。
2. 不可变来源与技术依赖闭包；完整 Go module、测试和 fixture，固定 go.mod/go.sum（若实际需要）；保留许可证与分发风险记录，按 [负责人许可决议](../docs/audits/g2-owner-license-policy-20261209.md) 不作为独立法律审批门禁。数据库实现以 go-sqldb 为唯一事实来源。
3. 经统一 Builder 生成的 Manifest、Registry 输入、编译图、授权编辑范围、制品摘要和检查定义。禁止人工伪造已生成的测试或制品证据。
4. 真实浏览器 Unkernel Guest 的正负向、资源预算、失败分类、结果一致性和复跑记录；需要历史输入时绑定其实际来源及字节。
5. 同一 Runner 执行，保存结构化证据及分析；性能研究需明确样本、存储语义和不确定性，不把 smoke 当作正式性能结论。
6. CI 与审查通过，独立 PR Rebase 合并；新实验不需要修改核心文件。

`research/` 仅保存独立原型及历史证据。能力不匹配、超预算或来源未闭合的候选记录为 BLOCKED，不注册、不改平台、不用宿主执行冒充 Guest 验收。安全或正确性修复走独立平台维护流程，不混入实验功能 PR。
