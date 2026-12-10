# G4 Runner v2 核心组件增量验收（2026-12-10）

状态：G4_CORE_COMPONENT_LOCALLY_VERIFIED；G4 整体验收未完成。关联 Issue #46、PR #47。

## 实施范围

Host Supervisor 使用已验收契约组件执行请求门禁、固定 Registry/Manifest 绑定、完整制品校验、真实事件归约、结果复核、唯一终态及取消/deadline/清理。Worker 使用同一契约复验实际字节，在 768 MiB、单 vCPU、无降级的真实 Unkernel Guest 中校验文件及工具身份，按通用 DAG 编译、链接、执行测试，回传真实退出码、摘要和有界输出。授权编辑通过固定 Go 1.27.4 编译的 ARM64 语法及约束检查器，检查器及来源纳入新版候选制品；非授权编辑由宿主请求门禁拒绝。原 G3 候选及证据不重新解释。

## 本地验收

- Node 24.22.3：旧 Host 10 项、新 Supervisor 27 项，37/37 通过。
- Go 1.27.4：编辑检查器 22/22 子测试通过；两次同机独立工具构建字节一致。
- G3 构建图 19/19、制品 13/13 回归通过，包括实际 Stage 01/05 固定来源测试输入。
- Chromium 159.0.8154.6：真实 Worker / Unkernel Guest 核心集成 10/10 场景通过。预期失败、取消等均按各场景契约断言，不当作实验成功。每个场景构建和终止一个 Worker。取消的 Guest stop 为 unconfirmed，不宣称确认 OS 资源回收。
- 受保护环境锁、Schema、G1 校验实现及依赖锁未修改。开发机 Python 3.13.17，CI 冻结 Python 3.13.18 未变更。

| 场景 | 实际终态 | 结果 |
|---|---|---|
| starter | failed | TEST_EXIT |
| multi-package | succeeded | accepted |
| tamper | failed | ARTIFACT_DIGEST |
| cancel-at-compile | cancelled | ABORTED |
| rerun | succeeded | accepted |
| solution | succeeded | accepted |
| syntax | failed | COMPILE_SYNTAX |
| unbound-import | failed | IMPORT_UNBOUND |
| build-constraint | failed | EDIT_CONSTRAINT |
| wrong-package | failed | EDIT_CONSTRAINT |

## 证据与剩余门禁

机器可读记录：[g4-runtime-core-20261210.json](g4-runtime-core-20261210.json)。包含实际源码摘要、制品身份、编译及测试摘要、退出码、清理记录与私有原始日志摘要。复跑入口为 `tests/build-g4-integration-corpus.py` 与 `web/tests/g4-runner-integration.mjs`；正向 Browser Runtime CI 执行同一真实集成。未公开上传私有候选或原始日志。各浏览器场景创建新 Supervisor；同一 Supervisor 取消后再次运行的产品回归仍待补足。

本次仅验收可独立验证的核心组件，不切换产品入口，不激活第二执行路径。原 Web 入口、静态构建及离线机制仍待迁移。Guest 私有工作区中的 fixture 独立只读保护尚待落实；取消期间宿主异步制品校验的资源闭合、真实 v2 deadline 与溢出测试待完成。G4 整体、G5 产品验收、G6 冻结、实验注册及部署均未授权或未执行。新提交须通过完整 CI 与代码审查后方可合并；不降低任何阶段验收门禁。

## CI 配置修正

首次远端 CI（提交 e64830eb0e5cb734e06c679d6133c25b787b9f70）在冻结环境门禁拒绝 Browser Runtime 工作流新增的第二个 Python pin。修正为提前安装已有 Python 3.12.16，保持唯一固定版本；契约审查仍使用 Python 3.13.18。未修改环境锁、检查器、运行时代码或本地真实 Guest 证据。修正后的新提交仍须通过远端完整 CI。
