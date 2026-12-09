# G2 固定来源与原生参考验收（2026-12-09）

状态：PARTIAL。基于 G1 已接受主线 `4ebf1c065a986751ecbefa97037c34cd150b8613`；[G1 最终验收](https://github.com/bruceblink/forgelab/pull/42#issuecomment-7539985993)。这是开发构建证据，不是用户执行、真实 Guest 或发布验收。环境锁保持 `forgelab-go-arm64-20261207`。

## 一、实际来源和工具链

- Stage 01：`stage-01-memory-kv`，commit `66c799227429ca9b52a291413614dd8b79a61bf1`，tree `4a3f7dcdb7507084a399ca3450fa8b16367d4a0c`。
- Stage 02：`stage-02-btree`，commit `916c2c6393ebfa68826712e44847af9d3887659e`，tree `7f080771460751418c2f09401454e256fd262052`。
- Stage 03：`stage-03-pager`，commit `d3b75daf9648170f815da8c3bba6f17dae9a4a48`，tree `3bd4a93db8e5b18b37ffee7127c484fbb183527e`。
- Stage 04：`stage-04-durable-kv`，commit `5c3b67058f67b64d960b9ad9b29930e401f8212c`，tree `8b055d6f268c846598a5287dcd40194897389b18`。
- Stage 05：`stage-05-table`，commit `7196d7fdfe513368f12ff87266100bc4945d2f73`，tree `aa947c406017d8fa637f31b5751331cdb3c1f998`。

远端 tag、实际隔离 checkout 的 commit/tree 均核对一致。各原始 checkout 未修改。Go 工具链实际为 Go 1.27.4 linux/amd64；跨目标元数据使用 linux/arm64、GOARM64=v8.0、CGO_ENABLED=0。开发主机并非用户后端。固定 Go 环境中执行：

```sh
export GOTOOLCHAIN=local GOWORK=off GOENV=off GOFLAGS='' GOPROXY=off GOSUMDB=off
GOOS=linux GOARCH=arm64 GOARM64=v8.0 CGO_ENABLED=0 go list -mod=readonly -json ./...
GOOS=linux GOARCH=arm64 GOARM64=v8.0 CGO_ENABLED=0 go list -mod=readonly -deps -test -json ./...
GOOS=linux GOARCH=arm64 GOARM64=v8.0 CGO_ENABLED=0 go list -mod=readonly -m -json all
GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go test -mod=readonly -count=1 -json ./...
GOOS=linux GOARCH=amd64 CGO_ENABLED=1 go test -mod=readonly -race -count=1 -json ./...
GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go vet -mod=readonly ./...
```

## 二、原生参考结果

| 固定快照 | 活动 package | 依赖记录（含测试变体） | 顶层通过测试 | 通过测试及子测试记录 | test/race/vet |
|---|---:|---:|---:|---:|---|
| Stage 01 | 1 | 133 | 2 | 2 | PASS |
| Stage 02 | 2 | 136 | 6 | 6 | PASS |
| Stage 03 | 3 | 139 | 10 | 10 | PASS |
| Stage 04 | 5 | 145 | 23 | 249 | PASS |
| Stage 05 | 7 | 151 | 47 | 317 | PASS |

五阶段全部以完整 ./... 执行，test、race、vet 退出码均为 0；test 与 race 的测试/子测试通过记录数一致。五阶段实际目标依赖记录未发现外部 Go module。记录数含测试变体、标准库，不是唯一生产依赖数。Stage 05 的七个活动 package 为 kv、btree、pager、durablekv、wal、codec、table，七个测试入口。Stage 05 原始 .go 文件中的 testdata/history_check.go 属于独立历史 fixture 工具，不是 ./... 活动 package。全量文件路径和合法排除的可信清单仍需正式归档及核验。

errgroup 源自 ForgeLab 同一主线，子树 `886bd56efeea7d53f99bf9c8bee5980957aa2ee4`。模块 go 1.22；固定 golang.org/x/sync v0.7.0。使用 -mod=vendor 的 ARM64 元数据：三个活动 package（internal/acceptance、solution、starter），136 个依赖记录；solution 与 starter 均是 package main。默认无额外 build tags 时 starter/main_test.go 被排除；-tags=negative_control 时恢复。独立 solution 的原生 test/race/vet 通过（各五个测试）；starter 负例实际退出 1，四项失败（TestCancellationPropagates、TestFirstErrorReturned、TestAllWorkersExit、TestParentCancellation），TestSuccess 通过。vendor 模式的 go list -m all 不支持，未通过动态下载绕行；实际包元数据和 vendor/modules.txt 共同提供已观测的外部依赖。迁移须保留上述行为，不能静默省略命令 package 或 starter 测试。需单独审查纯库 package 的固定输入设计；不为旧实验新增运行后端或随意放宽统一契约。

## 三、历史 WAL 实测

使用冻结 Stage 05 的 `stages/stage05/testdata/history_check.go`（SHA-256 `990e7a937ac576d9447ae14a8777856c0c439bd243bea9821f57e2ee2d734ce2`）作为固定驱动程序，在对应历史 commit 的 module 内运行 generate。编译与生成使用历史实现，不使用当前 Table 编码器生成旧格式。

- [PR #19](https://github.com/bruceblink/go-sqldb/pull/19)：commit `28a7f7cac901a5a1837a9d04989c61778ddea09e`；tree `4d91bdf8c59550c9b98d53670c0a92c56bc92b1f`；2501 bytes，SHA-256 `ce3306d62108fee8437329a8e889200c7caf1c5e35caa3ebfe5a77d1a1e46184`。
- [PR #20](https://github.com/bruceblink/go-sqldb/pull/20)：commit `87c5e1b40bfcfed0658e2b63b303c7168ad17428`；tree `44552994bffd7896b4ae676f22b256695f5282d9`；2475 bytes，SHA-256 `b845e2f82982388b7dd59372b9bc1eca959a1e5a73aeaf15949c4867b19abb5a`。

两个来源分别生成 15 行；每个来源两次生成的字节一致。冻结 Stage 05 对独立副本执行 get/duplicate/update/reopen/delete/reopen 及整数 alias 隔离，均 PASS；原始生成文件保持不变。随后新增复跑脚本实际执行通过（两次再生成、固定大小/摘要、复制验证、源 checkout 干净）。脚本只接受已经取得的三个固定源码 checkout，不下载、不改 tag、不在用户执行路径启动宿主 Go。

```sh
bash scripts/verify-dbl-history-fixtures.sh /path/to/pr19-checkout /path/to/pr20-checkout /path/to/stage05-checkout
```

这些是开发主机原生兼容性证据，不是 Guest-local reopen、fresh Guest fixture recovery 或物理崩溃耐久性证明。

## 四、许可证、证据留存及 G2 剩余门禁

go-sqldb 五个冻结 tag 无 LICENSE；项目 MIT 文件后来由 [PR #24](https://github.com/bruceblink/go-sqldb/pull/24) 合并（commit `513ba4eabf2f3bbb0b99dc6cb06b5091a1da0afe`）。不把该文件伪装成旧 tag 的内容。ForgeLab 根目录当前未发现项目级 LICENSE；errgroup vendor 中 x/sync 的 LICENSE、PATENTS、modules.txt 分别已核对 SHA-256：`2d36597f7117c38b006835ae7f537487207d8ec407aa9d9980794b2030cbc067`、`96f408bfae65bf137fc2525d3ecb030271c50c1e90799f87abf8846d8dd505cc`、`d80de5596000c685fef0d623df727dcc2f6650f993b5ec34a6dc34269c1300e4`。[源码分发与发布门禁](../source-release-gate.md) 仍保留，未完成完整许可、对应源码和授权闭包。

原始 metadata/test/race JSON、vet 日志、生成的两份原始 WAL 在本次隔离开发环境保留；[摘要记录](g2-source-admission-20261209.json) 绑定实际文件的 SHA-256。打包原始记录的调用未通过工具安全检查，本 PR 不提交原始日志整包或 WAL 原始字节；不声称已完成仓库持久归档。必须在后续受审查的 G2 证据变更中完成原始固定输入的持久化、逐文件来源与合法排除的证据、errgroup 迁移和真实多包 fixture 来源、依赖/许可闭包。未达标阻塞注册。G2 尚未关闭，G3/G4/G5 未开始，不修改活动 Runner、共享依赖或冻结环境，不部署或发布。

## 五、逐文件来源证据补充

[固定逐文件清单](g2-inventory-20261209/README.md) 补齐五个冻结数据库快照的全部跟踪文件、实际字节摘要、活动 package 与测试变体，以及 Stage 05 历史 fixture 工具的明确排除依据。共 103 条文件记录、54 条本地编译变体记录；重复生成一致，12 项来源审计回归通过。原始证据整包与历史 WAL 字节仍未持久化，errgroup 来源/迁移、许可及 Guest 验收仍待完成。

## 六、errgroup 纯库输入证据补充

[独立迁移验收](g2-errgroup-input-20261209.md) 证明两个活动纯库 package、四个编译变体、五项原始行为测试与固定 x/sync 来源的输入候选；starter 预期失败、授权参考替换、race/vet 与 ARM64 交叉编译均按既定边界验证。未注册、未修改活动 Runner，不代表真实 Guest 或许可闭包已完成。

## 七、独立真实多包输入证据补充

[独立真实多包样例](g2-real-module-20261209.md) 包含固定 Go 源码、同包和外部测试以及 package 相对路径 fixture。原生正负例、race、vet、ARM64 交叉编译通过，两个 package 的同名测试隔离及实际外部测试 ImportMap 已核对。G2 来源证据增加此 G5 验收输入，真实 Guest、历史原始字节持久化与许可闭包仍未完成。

## 八、历史 WAL 原始字节留存补充

[固定留存目录](g2-history-wal-20261209/README.md) 已保留 PR #19/#20 的两份原始合成 WAL。实际读取隔离开发环境的 original/replay，逐字节比较并验证固定摘要和长度；固定 Stage 05 使用 Go 1.27.4 再次在独立副本上通过各 15 行的历史兼容性检查。原始输入未改变。新增 CI 字节留存验证和篡改、截断、缺失/额外文件、符号链接及来源不匹配回归；原始审计 JSON 不改写。以上仅补足历史输入原始字节留存，原始日志整包和许可/对应源码闭包仍未完成，G2 保持 PARTIAL，不启动 G3、不注册实验、不部署或发布。

## 九、原始记录私有留存及许可来源核查

[后续留存与许可来源记录](g2-retention-license-20261209.md) 证明原始 30 份历史绑定记录及 15 份补充记录已在既有授权开发环境私有持久化，固定索引与实际文件校验通过，检查点 v38 已创建。原始 JSON 不改写；公开仓库只存放索引、核查记录和验证工具。go-sqldb MIT 后续许可提交及五阶段 ancestry、x/sync v0.7.0 五个上游 blob、Go 源 tag 及开发主机 notice 已核对。G2 仍需 ForgeLab 自有源码许可/授权、目标分发 notice 及对应源码门禁的明确闭包，既有发布阻塞保持。不将私有留存等同正式公开分发、异地备份或真实 Guest 验收。

## 十、目标 Go ARM64 发行包实际来源与 notice 清单

[Go 目标发行包审计](g2-go-arm64-20261209.md) 已读取并校验实际冻结 ARM64 官方发行包、同版本官方源码包的全部字节；12,026 个共有 src 文件及 38 个 notice 文件完全一致，6 个额外生成源码、1 个名称匹配测试文件单独记录，四个目标工具均为 AArch64 ELF64。原始包留存于授权私有环境，机器记录与验证脚本已固定；未重建官方二进制或验证全部产品合法分发。ForgeLab 自有源码许可/授权、实际对应源码发布门禁仍未关闭；G2 保持 PARTIAL。

## 十一、负责人许可政策决议与 G2 最终技术核查

[决议](g2-owner-license-policy-20261209.md) 记录 ForgeLab 自有源码 GPLv3 / AGPLv3 声明，固定 Unkernel 源码与 21 个 vendor 文件、历史 35 分片对应源码候选实际完整性复验。历史 BLOCKED 不改写为合规通过；负责人调整未来内部门禁，许可法律审查不独立阻塞技术验收。G2 技术证据已齐备，待本增量 CI、普通审查与 Rebase 合并；不提前进入 G3 或注册实验。

## 十二、最终审查：历史 WAL 复跑来源完整性

在独立临时 Stage 05 checkout 使用 Git assume-unchanged 隐藏 `stages/stage01/kv/store.go` 的实际字节变动，原复跑脚本仍返回 exit 0 和 PASS。该负例实测证明仅检查 Git status/commit/tree 不足以绑定实际文件。修复复用已有逐文件来源审计器的 tree-only 模式：在生成前、验证结束后逐文件核对固定 Git blob、文件集合、类型、路径、mode 与干净状态，同时固定 GOEXPERIMENT、去除外部 GOROOT 覆盖。17 项来源审计回归全部通过（新增 5 项 CLI 回归）；真实三份固定 checkout 完成 6 次全树校验，PR #19/#20 原始 WAL 的固定大小、摘要、Stage 05 兼容性仍通过。相同隐藏变动负例现在在生成前拒绝，原始源码未改。修复后复跑脚本 SHA-256 `ba492784cadf7b0d95f5993b4981e68c35a02c8ba7340804294273ca87db4196`；历史 JSON 中旧脚本摘要及所有历史证据保持原样。此为 G2 来源证据缺陷修复，不是 G3 或 Guest 实现。
