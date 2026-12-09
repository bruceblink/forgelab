# G2 独立真实多包 Go Module 验收样例

日期：2026-12-09。状态：SOURCE FIXTURE VERIFIED / GUEST NOT RUN。

本样例是 G5 通用能力验收输入，不是新增研究实验，也不是 G1 的不可执行占位制品。完整 Go 源码位于 [real-go-module](../../runner/contract/fixtures/real-go-module/)。本轮仅执行开发期原生对照、Go 构建元数据和 ARM64 交叉编译；不生成生产 Manifest、Registry、archive 或 testmain 配方，不注册实验。

## 固定输入与元数据

Module 路径：`github.com/bruceblink/forgelab/runner/contract/fixtures/real-go-module`。Go 1.27.4，语言级别 Go 1.27，linux/arm64、GOARM64=v8.0、CGO_ENABLED=0、无额外 tags。固定实验无授权编辑文件。使用全新、隔离的本地参考目录，禁用动态依赖获取。

- 全部九个输入文件：go.mod、四个普通 Go 文件、两个同包测试文件、一个外部测试文件和一个文本 fixture。
- 两个活动纯库 package：counter 与 report；report 依赖 counter。无外部 Go module。
- 七个实际本地编译变体：两个普通 package、两个内部测试变体、一个外部测试变体及两个生成 testmain 的身份记录。
- `report/testdata/expected.txt` 是固定 fixture。外部测试按原始 package 的相对路径读取；G4 必须保持契约规定的 Guest 测试工作目录。
- 实际 Go ImportMap 表明 report 的外部测试引用 report 的内部测试变体；其 testmain 同时绑定内部和外部变体。G3 必须保持此真实身份关系，不把内部测试变体替换为普通 archive。

五个顶层测试候选采用完整 package 路径与测试名构成全局 check ID。两个 package 各有一个 TestValue；counter.TestValue 含 empty、signed 两个子测试。父测试与子测试都真实执行，子测试不单独注册为顶层检查。

## 实际开发参考结果

| 场景 | 实际结果 |
|---|---|
| 完整 Module 原生 test | 2/2 package、5/5 顶层测试、2/2 子测试通过 |
| 完整 Module 原生 race | 同样 7/7 测试及子测试记录通过 |
| 原生 vet | 退出 0 |
| 两个测试目标的 ARM64 交叉编译 | 2/2 通过，输出为 ELF64 小端 AArch64 |
| report 私有 prefix 改错（隔离副本） | report 三项测试失败，counter 全部通过 |
| 缺失相对路径 fixture（隔离副本） | 仅 report.TestFixture 失败，其他测试通过 |

两个负例是实际宿主原生参考，不是已通过 admission 的有效用户输入，也不是 G1 的模拟结果。两个同名 TestValue 不借用彼此的 PASS。所有负例只修改一次性参考目录；正式 fixture 的原始文件字节保持不变。完整证据独立生成两次，字节一致。

[机器可读固定证据](g2-real-module-20261209.json) 记录所有输入的长度与 SHA-256、Go package 与测试变体、ImportMap、各场景实际结果和全局检查候选。按契约 source/fixture 投影独立计算固定 Module 摘要：

`975dcfb15c5dfd531e161dfae3a9db597b0a964b7731202216f135e251524a97`

这不是已签发的 Manifest 或 Registry 身份；正式 provenance 在候选合并后须绑定精确 commit/tree。固定证据文件 SHA-256：

`830084af93e2d611d5e7d8ceb3edad99e64fa4cea9434063ea69470fc9e48402`

## 复跑

在可信 linux/amd64 开发构建主机使用固定 Go 工具链：

```sh
python3 scripts/verify-g2-real-module.py > /tmp/forgelab-g2-real-module.json
cmp /tmp/forgelab-g2-real-module.json docs/audits/g2-real-module-20261209.json
```

验证器核对固定文件集合、Go 版本/目标、普通和内外部测试文件、实际测试变体及导入身份；执行原生正负例和交叉编译，仅在一次性目录保存开发参考二进制并清理。CI 复跑实际测试并与固定证据比较，不重写仓库中的预期文件。不是第二套 Module Builder。

## 仍未关闭的门禁

G2 来源证据现已包含独立真实多包样例与 errgroup 输入候选。历史 WAL 原始字节及原始日志持久化、许可和对应源码分发闭包仍未完成。G3 才生成实际 archive、testmain、importcfg/linkcfg 和制品；G4/G5 才接入真实 Unkernel Guest 与执行证据。G2 尚未关闭，不提前开启 G3，不扩大共享依赖、运行时或发布范围。
