# ForgeLab 基础运行环境冻结

此文档解释 [环境锁](../runner/platform-environment.lock.json) 的作用域与复跑方法。开发顺序和最终冻结条件仅见 [DEVELOPMENT_PLAN.md](../DEVELOPMENT_PLAN.md)，协议唯一权威仍是 [Runner Contract](../runner/contract/contract.md)。不是第二套运行规范。

## 冻结身份与证据

环境 ID：`forgelab-go-arm64-20261207`。参考提交：`d93b0d4cd7419fa01da32609280489ad970e37a5`；[CI](https://github.com/bruceblink/forgelab/actions/runs/47744702177) 和 [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/47744702217) 通过，属旧执行路径与 G1 候选基线。CI 原始日志记录 Node v24.22.3、Go 1.27.4、Chromium 159.0.8154.6/revision 1255、Python 3.13.18（契约复核）和 3.12.16（离线验证）。本轮保持这些版本，将原 Node/Python 的浮动补丁版本改为精确 CI pin。Node Linux x64 官方发行摘要在锁中记录，本轮可信开发主机重新下载并校验。

2026-12-10 负责人明确要求统一 Python 3.14 系列最新稳定补丁。新环境 ID：`forgelab-go-arm64-20261210-python31411`，基线 main `cdc5c5f9e9ea62b8728b9717c67d56f361b338e9`。精确版本 Python 3.14.11（[官方发行公告](https://www.python.org/downloads/release/python-31411/)），以 `.python-version` 和环境锁中的唯一 `python_version` 为准。旧版本及原证据不追溯改写。G1 固定依赖版本不变，仅 rpds-py 2026.9.1 更换为同版本 CPython 3.14 Linux x64 官方 wheel 摘要。完整旧锁到新锁的固定字节迁移由唯一精确基线校验，不允许其他锁内容漂移。新身份须通过全量复验后接受。

锁定内容：

- 唯一用户引擎 Unkernel v0.3.0-261129-61519ce、发行包与 kernel SHA-256、Go 1.27.4 ARM64 工具链发行包 SHA-256、linux/arm64、GOARM64=v8.0、CGO_ENABLED=0。
- 统一目标协议/Manifest v2、FL-CJSON-1，单 vCPU、768 MiB、1000–120000 ms deadline、64 KiB 输出、256 MiB 展开和 96 MiB 压缩上限、chunk 与编辑预算。均来源于现行契约，不声称当前旧 Runner 的所有路径符合目标预算。
- Node.js 24.22.3、pnpm 12.24.0、Playwright JS 1.65.1、Python helper 1.65.2 及 Chromium 159.0.8154.6/revision 1255；开发和 CI Python 统一为 3.14.11。固定 web 依赖定义（仅排除命令 scripts）、pnpm lock/workspace、G1 Python 依赖锁 SHA-256。实验 Go 依赖按各自 module 固定，不是新增平台依赖。

GitHub-hosted 构建主机 OS 镜像和 Actions 内部版本不是不可变发行镜像；普通用户浏览器版本亦不是强制安装项。该锁不宣称全宿主镜像、所有 Python 测试 helper 传递依赖或跨压缩器字节完全可重现。实际 Guest 运行与物理资源/持久性验收仍按契约，不由版本锁代替。

## 执行检查

`scripts/check-platform-environment.py` 使用 Python 标准库，只读检查环境身份。校验锁与现行 Schema、构建脚本、CI 版本、依赖摘要的一致性。CI 还测量已安装 Go/Node/pnpm/Python，Browser Runtime 实际核对生成的 kernel bytes、Playwright 浏览器元数据及 Chromium 可执行文件版本。既有构建脚本仍实际验证官方 Go ARM64 和 Unkernel 发行包字节，不以字符串对比代替。

```sh
python3 scripts/check-platform-environment.py
python3 tests/platform-environment.test.py
# 精确 Go、Node、pnpm 已安装后，检查实际开发环境：
python3 scripts/check-platform-environment.py --profile browser
# 已执行既有构建、依赖安装、Chromium 安装后：
python3 scripts/check-platform-environment.py --profile browser --assets --chromium
```

CI 对 PR 另传入精确 base SHA；已有环境锁通常必须与 base 内容完全一致。唯一已批准例外为上述 2026-12-10 Python 迁移，检查器严格匹配旧锁、新锁摘要和基线 commit，并验证只有 Python pin、对应 wheel 摘要和新环境身份变化。初次新增仅允许绑定已核对参考提交。任何必要的后续版本维护必须独立评审、版本化新身份及验收，不提供跳过校验的开关。这个检查是 CI/审查门禁，不是能够防御有权同时修改 CI 和检查器的维护者的安全机制。

在 G3/G4 替换旧构建实现时，允许将检查器的输入定位同步迁移至实际新消费者；不得调整锁中的目标版本、资源值或依赖边界。G4 产品构建增量将检查器指向唯一 v2 资源构建脚本，不再以旧预编译执行脚本为检查依据；正式阶段状态仍以实际合并与验收为准。只有 G6 完成后才冻结核心文件摘要及允许变更范围，进入仅扩展实验模式。

## Python 3.14.11 迁移复验（2026-12-10）

统一使用精确稳定版本 3.14.11，而不是浮动的 3.14 或旧的分用途版本。开发环境采用仓库 `.python-version` 或明确选定的同版本解释器；CI 在实际调用 Python 前安装该版本。环境检查拒绝其他补丁版本、非 final 发行、浮动 pin 与额外 Python pin。Go/Unkernel/Node/pnpm/Chromium、目标资源预算和其余依赖版本未变。

开发期在 ForgeLab 专用目录安装经 SHA-256 校验的 GitHub Actions Python 3.14.11 Linux x64 发行资产，不改变 Sprite 系统 Python。由于此发行资产被解包至自定义目录，启动时显式设置对应解释器目录及动态库目录；不能仅凭默认系统命令的版本推断项目解释器已切换。

- 18 项环境回归通过，含精确批准的旧锁到新锁迁移、错误 base、非 Python 资源漂移与浮动版本拒绝。
- 固定 G1 依赖按哈希安装成功，pip check 和 5 项独立复核工具通过；rpds-py 2026.9.1 仅替换为同版本 cp314 Linux x64 官方 wheel 摘要。
- G2 相关 47 项回归通过；G3 构建图 19 项、制品 13 项通过。G4 两份候选的 14 个输出文件（50,439,953 字节）与 Python 迁移前逐字节一致。
- Python Playwright 1.65.2 实际启动 Chromium 159.0.8154.6 成功；尚不能代替完整新环境离线回归。
- 用 Python 3.14.11 和原精确环境锁重新扫描 Go 官方 ARM64 与源码归档，历史 G2 记录逐字节匹配。历史证据使用其原始锁身份：重放旧记录时先从 `cdc5c5f9e9ea62b8728b9717c67d56f361b338e9` 导出旧 `runner/platform-environment.lock.json`，传入审计脚本的 `--lock`；新环境下重新生成的独立报告使用新身份，不改写历史记录。

具体环境与制品摘要见 [Python 迁移记录](audits/python-31411-migration-20261210.json)。新身份已随 PR #47 通过完整 CI、最新提交普通审查及 Rebase 合并；合并后的两套主线 CI 均通过。该环境验收不代表 G4 整体或离线生产验收。

## 本轮验收证据

本轮在隔离可信开发主机校验 Node.js 官方包、精确 Go/Node/pnpm、冻结依赖安装、11 项环境检查回归、182 项 G1 测试和 Python 独立合成制品复核；Issue #37 的四个新负例在旧校验器下实际失败，修复后通过。具体构建、浏览器复跑、CI 和未测项以对应 PR 及 [本轮证据](audits/platform-environment-20261207/README.md) 为准。历史 G1 证据未重写。

本次锁定基础环境，不表示 CORE_FROZEN、真实 v2 注册、生产发布或源码/鉴权门禁已关闭。
