# G2 冻结数据库来源逐文件证据

日期：2026-12-09。状态：PARTIAL / DATABASE SOURCE INVENTORY VERIFIED。

本次只核对 go-sqldb Stage 01–05 的固定源码及目标构建元数据。它是 G2 来源证据，不是 Module Builder、Runner Manifest、Guest 验收或发布许可。基线及原生 test/race/vet 结果见 [G2 首轮审计](../g2-source-admission-20261209.md)。

## 固定证据

五个冻结快照的实际 Git commit/tree 与既有基线一致。每份 JSON 对全部跟踪文件记录相对路径、Git mode、Git blob、实际字节数、原始 SHA-256 和明确用途。活动 Go 文件依据实际 Go 1.27.4 的 linux/arm64、GOARM64=v8.0、CGO_ENABLED=0、无额外 tags 元数据，而不是仅靠文件名推断。对每份证据独立生成三次，最终文件逐字节一致。

| 快照 | 全部跟踪文件 | 普通 Go 文件 | 同包测试文件 | 活动 package | 本地编译变体 |
|---|---:|---:|---:|---:|---:|
| Stage 01 | 9 | 1 | 1 | 1 | 3 |
| Stage 02 | 13 | 2 | 2 | 2 | 6 |
| Stage 03 | 17 | 3 | 3 | 3 | 9 |
| Stage 04 | 26 | 5 | 8 | 5 | 15 |
| Stage 05 | 38 | 7 | 15 | 7 | 21 |

跨五个快照共 103 条文件记录、54 条本地编译变体记录（快照之间会重复，不代表不同源码总量）。每个活动 package 的普通编译、内部测试变体、生成 testmain 身份均核对；本地直接导入能解析到已观测的依赖集合。五个快照没有外部 Go module、外部测试文件或未审查的 Go 构建约束排除。标准库导入集合只是来源元数据，G3 仍须生成并校验真实 archive/export data 和 test recipe。

Stage 05 的 `stages/stage05/testdata/history_check.go` 单独核对固定文件 SHA-256。实际默认 `go list ./...` 不包含该 package；显式 `go list ./stages/stage05/testdata` 返回其独立 main package，因此记录为历史 fixture 工具，不列为活动 Module 编译输入。原始文件仍保留在固定清单。

## 复跑

使用已取得的五个精确、干净源码 checkout 和固定 Go 1.27.4；本工具不会联网获取源码、移动标签或修改 checkout。调用者在可信开发构建环境执行：

```sh
python3 scripts/audit-g2-source-inventory.py stage01 /path/to/stage01-checkout > /tmp/stage01-inventory.json
cmp /tmp/stage01-inventory.json docs/audits/g2-inventory-20261209/stage01.json
# stage02、stage03、stage04、stage05 使用相同方式和各自固定 checkout。
python3 tests/g2-source-inventory.test.py
(cd docs/audits/g2-inventory-20261209 && sha256sum -c SHA256SUMS)
```

审计器只接受预定的五个 commit/tree；核对 checkout 文件集合与 Git blob 原始字节，拒绝脏文件、忽略的额外文件、非普通文件、不支持路径/命令 package、未分类源码、未知排除、缺失/不一致的编译变体和未绑定导入。实际源验证前后均检查固定树。12 项离线合成回归通过，包括 Git assume-unchanged 无法掩盖原始字节变化。CI 复跑合成回归和固定证据摘要；CI 本步骤不重新下载 go-sqldb，不能将摘要校验当成远端 Tag 新鲜度检查。正式构建仍须重核远端 Tag、实际工具和来源。

## 保留的 G2–G6 阻塞

- 数据库五阶段的固定逐文件证据已完成；尚未将其注册为正式实验。
- Stage 04/05 的原始 WAL 测试 `TestRestartAfterProcessExit` 会用 `exec.Command(os.Args[0], "-test.run=^TestRestartAfterProcessExit$")` 启动同一个测试二进制子进程，并故意跳过 Close。真实 Unkernel Guest 必须证明该测试语义、子进程清理和 deadline，不得删除或跳过该测试，也不得替换为宿主执行。
- errgroup 的命令 package、negative_control 标签及外部 x/sync 来源仍待在统一纯库切片内迁移和验收；不得从文件名推定排除 vendor 源码。
- 历史 WAL 原始字节持久化、原始 metadata/test 日志归档、独立真实多包内外测试样例及许可/对应源码分发闭包仍未完成。原始 WAL 固定摘要和已验证复跑工具继续有效，不重复生成替代历史来源。
- G2 未关闭，不开始 G3/G4，冻结环境、活动 Runner、依赖和数据库标签均保持不变。
