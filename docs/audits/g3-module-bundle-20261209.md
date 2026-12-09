# G3 完整 Module Bundle 与参考编译验收（2026-12-09）

状态：**PARTIAL / BUNDLE AND HOST REFERENCE VERIFIED LOCALLY**。本增量基于 PR #44 已通过全部 5 项 CI 的前一提交 `36d6abc1bcc72d1b3a1a4778ef11c62485b8c863`，在同一分支推进，不修改活动 Runner、Schema、环境锁、数据库标签或发布配置。

## 实现

- `runner/builder/module_graph.py` 增加可选实际字节捕获接口。在同一受审查源码快照及实际 Go 元数据生成过程中捕获 archive；源码和配方在完成快照及固定原始输入复验后按记录逐字节校验，再一次性交付。图阶段既有输出不改变。
- `runner/builder/module_bundle.py` 将实际源码、fixture、依赖 archive、testmain/importcfg/linkcfg、固定 Go ARM64 compile/link、来源和依赖证据装配为唯一受控 USTAR/gzip 制品。源身份与原始来源记录来自已经审查的开发期输入（不是面向用户的任意请求或独立发布授权）。验证目标工具发行包全量固定 SHA-256、实际 AArch64 ELF 工具身份、第三方模块 ZIP 固定摘要、Go dirhash h1、go.mod h1 与 vendored 文件原始字节。保留完整第三方 ZIP 及 vendor 模块索引；未将宿主编译的实验 package 纳入 Guest 制品。
- 按固定文件顺序、普通权限、零 uid/gid/mtime、无额外 gzip 文件名生成单成员 gzip 与 USTAR；8 MiB 分块、连续 index，计算实际 artifact、chunk、file 与规范化 Manifest 摘要。候选 Registry 使用相同固定契约字段，不进入正式运行时目录。
- `runner/builder/verify_bundle.mjs` 直接复用现有 G1 verifyBinding、verifyArtifact 验证实际制品全部字节、来源绑定、配方、编译图及 base_module_sha256。只有验证完成且输出路径不存在时才将私有临时目录交付，不覆盖既有制品。
- `runner/builder/verify_host_recipe.py` 在 G1 校验后独立复核实际 tar 记录与摘要，只将两条固定 Guest 根路径映射到一次性宿主目录。使用 Go 1.27.4 宿主工具实际交叉编译全部编译单元、链接所有测试目标；生成的 AArch64 ELF 只供开发期对照，绝不执行、注册、分发或作为 Guest 输入。模块包使用固定语言版本，Go 生成 testmain 使用 go1.27。未证明实际 Guest 端工具调用、进程/测试语义、内存及 deadline。

## 四个实际候选

使用 Go 1.27.4 linux/amd64 开发工具、目标 linux/arm64 GOARM64=v8.0 CGO_ENABLED=0、Node 24.22.3、本地 Python 3.13.17。冻结 CI Python 3.13.18 未更改；本地补丁版本差异显式保留，远端 CI 将实际复验。远端 Stage 01/05 tag 重新解析为既有固定 commit/tree，原始 checkout 在测试前后核对不变。固定 Go ARM64 官方发行包与 x/sync v0.7.0 上游 ZIP 的完整摘要均复验通过。

| 候选 | 文件数 | 展开字节 | 压缩字节 | 分块 | 编译单元 | 测试目标 | 顶层测试 |
|---|---:|---:|---:|---:|---:|---:|---:|
| errgroup | 149 | 92244150 | 24199587 | 3 | 4 | 1 | 5 |
| 独立多包 | 153 | 92159525 | 24152471 | 3 | 7 | 2 | 5 |
| DBL Stage 01 | 141 | 92134152 | 24151489 | 3 | 3 | 1 | 2 |
| DBL Stage 05 | 191 | 92366166 | 24187883 | 3 | 21 | 7 | 47 |

合计 35 个编译单元、11 个 AArch64 测试目标的实际参考编译与链接均通过；保留完整 59 个顶层测试（5+5+2+47），未执行目标测试。各候选均满足固定压缩、展开、分块及 Manifest 长度预算。独立多包候选两次生成的所有输出文件字节完全一致（同一开发主机、暖 Go cache）；未声称独立冷缓存或跨主机编译制品可重复。

实际 13 项回归通过，包含四个固定输入的 G1 验证/实际参考编译、依赖来源摘要错误拒绝且无残留输出、真实 chunk 同长度篡改拒绝、重复制品字节一致、pack 路径/文件前缀冲突、输入变更及错误目标发行包等负例。默认 CI 需要下载一次两份固定上游文件并核对摘要，运行 12 项通过、1 项数据库 checkout 测试按缺少外部 checkout 跳过；本地显式指定已存在的数据库 checkout 时运行全部 13 项。该步骤不发布制品，不获取移动的数据库标签，也不修改 GitHub 工作流权限。

完整机器记录见 [g3-module-bundle-20261209.json](g3-module-bundle-20261209.json)（记录实际本地候选/Manifest/工具证据，宿主生成的测试二进制摘要为当次证据，非跨目录稳定身份）。完整原始执行日志留在现有授权 Sprite 私有持久化目录，SHA-256 `3fa8e1faac613b319f3c6aaf4cee157b9d2039361c695b53cf8130e584739e8c`；未公开上传日志或二进制。

## 复跑

```sh
export FORGELAB_G3_TARGET_GO=/path/to/go1.27.4.linux-arm64.tar.gz
export FORGELAB_G3_X_SYNC_ZIP=/path/to/x-sync-v0.7.0.zip
# 可选：已有 stage01、stage05 的精确干净 checkout
export FORGELAB_G3_DB_CHECKOUTS=/path/to/frozen-checkouts
# 可选：指定已安装的冻结 Node 24.22.3
export FORGELAB_G3_NODE=/path/to/node
python3 -B tests/g3-module-bundle.test.py
node runner/builder/verify_bundle.mjs /path/to/private-candidate
python3 -B runner/builder/verify_host_recipe.py /path/to/private-candidate
```

G3 仍待独立冷缓存复验和最终 CI、审查与合并。G4/G5 的真实 Guest 执行、取消、清理、资源与测试证据尚未验收。没有改变许可证政策或扩大公开分发。
