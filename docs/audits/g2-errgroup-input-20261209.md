# G2 errgroup 纯库 Module 输入迁移证据

日期：2026-12-09。状态：PARTIAL / SOURCE INPUT CANDIDATE VERIFIED。

本次完成首批 errgroup 的开发期输入迁移与来源验证。候选不属于现行用户执行路径，不生成 Manifest、Registry、archive、testmain 或编译配方，不引入第二个 Module Builder。后续 G3 必须使用通用构建器处理固定 Module 输入；G5 必须用真实 Unkernel Guest 编译、链接和测试。

## 一、固定来源与变换

历史来源为 ForgeLab commit `4ebf1c065a986751ecbefa97037c34cd150b8613` 的 `experiments/go-errgroup-cancellation` 子树 `886bd56efeea7d53f99bf9c8bee5980957aa2ee4`。工具直接读取经核验的固定 Git 子树，核对全部 16 个原始 blob；不使用调用者提供的工作区文件替换原始内容，不联网获取依赖。浅 checkout 校验的是相同的固定子树身份，历史 commit 仍是来源记录。

- 保留原始 go.mod（语言级别 Go 1.22）、go.sum、internal/acceptance/acceptance.go 及已有 x/sync v0.7.0 vendor 文件的原始字节。
- 原 starter/main.go 仅将 package 声明改为 taskgroup，作为授权编辑文件 `src/taskgroup/run.go`。
- 原 solution/main.go 仅变更 package 声明，作为同一路径的完整参考替换，单独存放于 Module 外，不形成第二个活动 package。
- 两份旧测试 wrapper 去掉 starter 独有的固定 negative_control 前缀后，原始字节完全相同；候选采用单一 `taskgroup/run_test.go`，只变更 package 声明，无额外 tags。五项测试及共享 acceptance 实现保持不变。
- 固定 `taskgroup/dependencies.go` 以空白导入绑定已 vendored 的 errgroup provider。此文件不可编辑。starter 本身仍丢弃错误、不传播取消；参考替换移除 sync 导入，使用已绑定的 errgroup provider，不增加未声明导入。

这是一项明确记录的新候选输入变换，不把迁移后的文件冒充原始 Git 树。所有原始路径、blob 和摘要、变换对应关系、12 个候选文件、参考替换和有效文件摘要见 [机器可读证据](g2-errgroup-input-20261209.json)。正式来源/许可及静态制品仍待接受；本次不复制原始 vendor 源码到仓库的新目录，不扩大分发。

## 二、实际构建元数据

工具链 Go 1.27.4，目标 linux/arm64，GOARM64=v8.0，CGO_ENABLED=0，无额外 build tags，使用现有 vendor 输入。两种输入各自实际执行 go list 及 go list -deps -test。

- 两个活动纯库 package：internal/acceptance、taskgroup。
- 四个本地编译变体：acceptance 普通 unit、taskgroup 普通 unit、taskgroup 同包测试变体及生成 testmain。后者是实际 Go 元数据记录的身份，不是本次生成的编译配方。
- x/sync v0.7.0 的 errgroup.go、go120.go 活动；pre_go120.go 因实际 !go1.20 构建约束被排除。完整依赖来源、许可证、archive/export data 仍需按 G2/G3 验收。
- 编辑前后 package、变体、文件集合、标准库依赖集合及外部依赖身份一致；普通和同包测试变体只减少 sync 直接导入，没有增加导入。

## 三、实际验收

开发主机 linux/amd64，Go 1.27.4，原生参考 test（starter、solution），solution race，以及两者 vet。真实测试输出按固定测试名称核对，不允许额外测试、缺失、跳过或意外 package 终态。

| 检查 | starter | 授权参考替换 |
|---|---|---|
| TestAllWorkersExit | 失败（预期） | 通过 |
| TestCancellationPropagates | 失败（预期） | 通过 |
| TestFirstErrorReturned | 失败（预期） | 通过 |
| TestParentCancellation | 失败（预期） | 通过 |
| TestSuccess | 通过 | 通过 |
| 原生 test exit | 1（预期） | 0 |
| race | 未执行 | 5/5 通过 |
| vet | 通过 | 通过 |
| ARM64 测试二进制交叉编译 | 通过 | 通过 |

实际 ARM64 交叉编译输出核对 ELF64 小端 AArch64 架构；不执行这些二进制，不将宿主交叉编译产物作为 Guest 输入。验证结束检查原始 Module 字节保持不变。七项离线来源变换、完整性和隔离回归全部通过。完整迁移证据重复生成两次、字节一致。

## 四、复跑

从已包含固定历史子树的 ForgeLab checkout，在可信开发构建主机执行：

```sh
python3 tests/g2-errgroup-input.test.py
python3 scripts/verify-g2-errgroup-input.py > /tmp/errgroup-input.json
cmp /tmp/errgroup-input.json docs/audits/g2-errgroup-input-20261209.json
# 可选择将候选材料化到一个尚不存在的、仓库之外的目录：
python3 scripts/verify-g2-errgroup-input.py --materialize /tmp/errgroup-v2-candidate
```

验证模式使用隔离临时目录；材料化模式只创建新目录，拒绝覆盖和仓库内输出。CI 复跑同一固定变换和实际 Go 参考测试，并比对固定证据，不重新生成仓库预期文件。

固定证据 SHA-256：`fddd89e1ee05119bbd648dbd7a2b58cbfc29cd9c8a0f76733ee0ecce415d1a99`。

## 五、剩余门禁

errgroup 的输入设计及开发期参考已验证，尚未注册或接入 Runner。G2 仍需独立真实多包内外测试 fixture、历史 WAL 原始字节持久化以及许可、完整依赖来源和对应源码分发闭包。G3 真实通用构建算法、实际编辑语法检查与 G4/G5 真实 Guest 执行仍未实施或验收。活动 legacy errgroup 文件与 Runner、冻结环境和共享依赖保持不变。G2 不提前关闭。
