# G3 通用 Module Builder：构建图阶段验收（2026-12-09）

状态：**PARTIAL / GRAPH STAGE VERIFIED LOCALLY**。基础主线 `8e884177deadbfc4fc0ff318f198b6e8a5bfe105`，Git Tree `3e2534fb07a0de18c5ff25869a173d70da80cfbd`。G2 PR #43 已 Rebase 合并，源分支删除，主线 CI 48293139461 与 Browser Runtime 48293139544 均成功。当前只实现 G3 的开发期构建图阶段，未修改活动 Runner、冻结环境或实验注册。

## 实现边界

唯一通用组件 `runner/builder/module_graph.py` 消费已经审查的源码文件清单与实际文件字节。输入描述是开发期内部结构，不是新的 Manifest/Runner 协议。校验完整输入集合、路径、文件类型、大小、SHA-256、显式排除与预算；复制至一次性私有快照，再使用冻结 Go 1.27.4 的实际 linux/arm64、GOARM64=v8.0、CGO_ENABLED=0、无额外 tags、readonly/vendor 模式收集 Go package 及依赖元数据。模块解析关闭代理和直接 VCS 下载。前后重新核对固定输入字节。

- 生成普通 package、同包测试、外部测试及 Go 生成的 testmain 编译单元，保留实际 Go ImportMap 对编译器 import identity 的绑定。不从括号后缀猜测 provider。
- Go 的同包测试 Imports 元数据可以重复列出普通与测试共同依赖。仅对此真实工具元数据进行集合归一；不放宽 Manifest 重复标识规则，也不接受冲突绑定。
- 使用实际 Go 生成的 testmain 字节，不另写测试框架模板。严格提取测试表中的顶层测试；保留 TestMain 调用。尚不支持的非空 benchmark、fuzz、example 表失败关闭。
- 记录实际预制标准库及固定 vendor archive 的字节数和 SHA-256，生成完整直接 importcfg、目标传递 linkcfg、确定性拓扑顺序、源码/配方文件记录与 base_module_sha256。链接身份冲突、环或缺失 provider 均拒绝。
- 当前 Go export cache 中的 archive 用于开发期构建对照和字节测量。未将其持久化为可发布制品，未把宿主编译的实验 package 作为 Guest 输入，未生成可运行 Bundle/Manifest/Registry。实际编译/链接命令等价性、工具链与归档绑定、完整静态预算、Guest 内存和终态证据仍待后续实现。未将开发期 Go test 二进制当作正式实验。

## 实测结果

四个首批输入均使用同一组件；分别在两个独立源码快照上生成，输出字节一致（同一开发环境与 Go cache，不宣称跨主机或独立冷缓存二进制可重复性）。

| 固定输入 | 审查文件 | package | 编译单元 | 外部/标准库 archive | 测试目标 | 顶层测试 |
|---|---:|---:|---:|---:|---:|---:|
| errgroup | 12 | 2 | 4 | 130 | 1 | 5 |
| 独立多包样例 | 9 | 2 | 7 | 129 | 2 | 5 |
| DBL Stage 01 | 9 | 1 | 3 | 129 | 1 | 2 |
| DBL Stage 05 | 38 | 7 | 21 | 129 | 7 | 47 |

三个数据库/独立样例共享 129 份标准库 archive，实际合计 58,616,980 bytes；errgroup 额外一份固定 x/sync archive，总计 58,677,752 bytes。Stage 05 的源/fixture 记录 84,902 bytes、配方记录 133,474 bytes；未超过当前阶段的 256 MiB 展开预算，仍未加入完整工具及 Bundle。此前未使用 trimpath 的 archive 容量测量与本次实际字节身份分开记录。

本地 19 项测试通过：CI 默认 17 项，另 2 项验证已存在的 Stage 01/05 精确 Git checkout，并在开始与结束核对来源清单。正向检查包括独立多包、errgroup、外部测试独有 package、TestMain、固定源码摘要和配方摘要；负向检查包括隐藏的未分类/篡改源输入、未绑定导入、非法路径、依赖环、link identity 冲突、未知测试表。实际 Stage 05 检查保留完整 47 项顶层测试，包括 TestRestartAfterProcessExit。

### 固定图阶段的本地参考摘要

摘要算法：对图阶段输出使用 Python json.dumps(sort_keys=True, separators=(",", ":")) 后 UTF-8 SHA-256；该摘要仅用于复核本地构建记录，不是 Manifest SHA-256 或 Registry 身份。源码 base_module_sha256 使用现有契约投影。不同可信构建主机应重新验证实际 archive 字节，而非把本地摘要当作签名。

- errgroup 图：`fccd17ecf1b8e74b303ecb5017527b6aea9b88d8ac3c2e028ba2dc179fbc9af7`，源码：`0df5ea4217806d10584abcb97ec2b38a8c47977a3f76b998fcdcd8ff3bd8e64b`。
- 独立多包图：`a53d33014e2202a0a139c2bd4cbebdf9ce781d7445560dc567053c912440d32d`，源码：`975dcfb15c5dfd531e161dfae3a9db597b0a964b7731202216f135e251524a97`。
- Stage 01 图：`ada2c6fac4b8ff1aba75128fea6d1969dc53cd0968bf5fe636abc29fba21ffbf`，源码：`a9197e6f3c71b58915d23e36761309da0cfa3eec1072702937fc3120cb93cfce`。
- Stage 05 图：`56f2de8f9c0c563b392ec645400ef6e91d3300da5ba490a6ea161e16a06cedd7`，源码：`0ac2137b1d85fde8e457b1c160233a9c5821124f8d30c28e7f0803fd29841ab4`。

### 复跑

```sh
# 固定 Go 1.27.4，仓库根目录，CI 默认参考测试。
python3 -B tests/g3-module-graph.test.py
# 可选：目录含已存在且干净的 stage01、stage05 固定 Git checkout。
FORGELAB_G3_DB_CHECKOUTS=/path/to/frozen-checkouts \
  python3 -B tests/g3-module-graph.test.py
# 开发期通用组件：使用外部已经审查的输入清单，而非用户任意请求。
python3 runner/builder/module_graph.py /path/to/module /path/to/reviewed-inventory.json
```

本轮不调整冻结版本、依赖、资源上限、Schema、活动 Runner、数据库标签、发布工作流或许可证政策。G3 下一增量应将实际 archive、源码/fixture、工具和配方装配为完整可校验制品，并通过现有 G1 组件验证。G4/G5 不提前启动。
