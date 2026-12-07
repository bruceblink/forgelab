# ForgeLab 基础运行环境冻结

此文档解释 [环境锁](../runner/platform-environment.lock.json) 的作用域与复跑方法。开发顺序和最终冻结条件仅见 [DEVELOPMENT_PLAN.md](../DEVELOPMENT_PLAN.md)，协议唯一权威仍是 [Runner Contract](../runner/contract/contract.md)。不是第二套运行规范。

## 冻结身份与证据

环境 ID：`forgelab-go-arm64-20261207`。参考提交：`d93b0d4cd7419fa01da32609280489ad970e37a5`；[CI](https://github.com/bruceblink/forgelab/actions/runs/47744702177) 和 [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/47744702217) 通过，属旧执行路径与 G1 候选基线。CI 原始日志记录 Node v24.22.3、Go 1.27.4、Chromium 159.0.8154.6/revision 1255、Python 3.13.18（契约复核）和 3.12.16（离线验证）。本轮保持这些版本，将原 Node/Python 的浮动补丁版本改为精确 CI pin。Node Linux x64 官方发行摘要在锁中记录，本轮可信开发主机重新下载并校验。

锁定内容：

- 唯一用户引擎 Unkernel v0.3.0-261129-61519ce、发行包与 kernel SHA-256、Go 1.27.4 ARM64 工具链发行包 SHA-256、linux/arm64、GOARM64=v8.0、CGO_ENABLED=0。
- 统一目标协议/Manifest v2、FL-CJSON-1，单 vCPU、768 MiB、1000–120000 ms deadline、64 KiB 输出、256 MiB 展开和 96 MiB 压缩上限、chunk 与编辑预算。均来源于现行契约，不声称当前旧 Runner 的所有路径符合目标预算。
- Node.js 24.22.3、pnpm 12.24.0、Playwright JS 1.65.1、Python helper 1.65.2 及 Chromium 159.0.8154.6/revision 1255；CI Python 版本如上。固定 web 依赖定义（仅排除命令 scripts）、pnpm lock/workspace、G1 Python 依赖锁 SHA-256。实验 Go 依赖按各自 module 固定，不是新增平台依赖。

GitHub-hosted 构建主机 OS 镜像和 Actions 内部版本不是不可变发行镜像；普通用户浏览器版本亦不是强制安装项。该锁不宣称全宿主镜像、所有 Python 测试 helper 传递依赖或跨压缩器字节完全可重现。实际 Guest 运行与物理资源/持久性验收仍按契约，不由版本锁代替。

## 执行检查

`scripts/check-platform-environment.py` 使用 Python 标准库，只读检查环境身份。校验锁与现行 Schema、构建脚本、CI 版本、依赖摘要的一致性。CI 还测量已安装 Go/Node/pnpm/Python，正负向浏览器矩阵实际核对生成的 kernel bytes、Playwright 浏览器元数据及 Chromium 可执行文件版本。既有构建脚本仍实际验证官方 Go ARM64 和 Unkernel 发行包字节，不以字符串对比代替。

```sh
python3 scripts/check-platform-environment.py
python3 tests/platform-environment.test.py
# 精确 Go、Node、pnpm 已安装后，检查实际开发环境：
python3 scripts/check-platform-environment.py --profile browser
# 已执行既有构建、依赖安装、Chromium 安装后：
python3 scripts/check-platform-environment.py --profile browser --assets --chromium
```

CI 对 PR 另传入精确 base SHA；已有环境锁必须与 base 内容完全一致。初次新增仅允许绑定已核对参考提交。任何必要的后续版本维护必须独立评审、版本化新身份及验收，不提供跳过校验的开关。这个检查是 CI/审查门禁，不是能够防御有权同时修改 CI 和检查器的维护者的安全机制。

在 G3/G4 替换旧构建实现时，允许将检查器的输入定位同步迁移至实际新消费者；不得调整锁中的目标版本、资源值或依赖边界。旧固定 binary / 256 MiB 分支尚存在，不是最终冻结实现。只有 G6 完成后才冻结核心文件摘要及允许变更范围，进入仅扩展实验模式。

## 本轮验收证据

本轮在隔离可信开发主机校验 Node.js 官方包、精确 Go/Node/pnpm、冻结依赖安装、11 项环境检查回归、182 项 G1 测试和 Python 独立合成制品复核；Issue #37 的四个新负例在旧校验器下实际失败，修复后通过。具体构建、浏览器复跑、CI 和未测项以对应 PR 及 [本轮证据](audits/platform-environment-20261207/README.md) 为准。历史 G1 证据未重写。

本次锁定基础环境，不表示 CORE_FROZEN、真实 v2 注册、生产发布或源码/鉴权门禁已关闭。
