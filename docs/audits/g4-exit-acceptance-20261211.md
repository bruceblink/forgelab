# G4 统一 Runner v2 退出验收记录（2026-12-11）

## 1. 结论与验收基线

**技术退出条件：PASS。** 本记录仅验收 G4 已集成的唯一 Runner v2 实现，绑定已合并、完整复验的实际代码基线，不是 G5 首批实验全量验收或 G6 平台冻结。

- 审核基线 main：`a7887c2a0c3d6998e896c862fd0a12c06f2f6a46`。
- Git Tree：`e2fb4e94e1119a8ac06d74fbeee0dc4a859eaded`。
- [PR #53 最终验收](https://github.com/bruceblink/forgelab/pull/53#issuecomment-7624547961) 已完成；准确 head、Rebase 合并 SHA、全部实际 checkout 和 Tree 一致。
- 核查时远端仅 main，无开放 PR；Sprite HEAD、origin/main、暂存 Tree 均与上述基线一致，工作树干净，无活动 exec session。未发现可见竞争写入，不声称核实 dot 私有活动。
- [Issue #46](https://github.com/bruceblink/forgelab/issues/46) 的正式关闭以本验收记录及开发计划通过文档 PR 审查、Rebase 合并和相应主线复验为准。记录合并前不启动 G5。

权威依据：[开发计划 G4](../../DEVELOPMENT_PLAN.md#g4--完成统一-runner-v2)、[Runner Contract §5–11](../../runner/contract/contract.md)。不另立规范、不增加验收条件或扩大功能范围。

## 2. 完整当前基线 CI 与本地复核

准确 SHA 的 push [CI](https://github.com/bruceblink/forgelab/actions/runs/48806623482) / [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/48806623435)，均为 attempt 1；五项作业和适用步骤通过。逐一核对原始 checkout 日志，不用 PR CI 代替主线 CI：

| 作业 | Job ID | 实测与检查 |
|---|---:|---|
| native-reference | 150058633221 | Go vet、race 100 次原生参考测试通过；不是用户执行后端 |
| contract-reference | 150058632539 | G1 341/341，无跳过；来源、历史 WAL、图、制品、编辑检查及独立向量通过 |
| web | 150058633389 | 45 pass + 1 预期 staged-assets skip；类型检查通过 |
| browser (0) | 150058633492 | staged Web 46/46；真实 Guest 13/13；产品浏览器 26/26；静态校验及完整 HTTP 离线矩阵通过 |
| browser (1) | 150058633050 | staged Web 46/46；负向及生命周期 11/11；真实 native decoder 关闭测试通过 |

两 Browser Runtime 分片的 Web 均为零跳过。环境检查确认 Go 1.27.4、Node 24.22.3、pnpm 12.24.0、Python 3.14.11、Chromium 159.0.8154.6 及固定 Unkernel；未修改环境锁。负责人接受本地 Sprite Python 3.14.4 与 3.14.11 的补丁版本差异，仅作为环境偏差记录；正式 CI 仍使用冻结版本。

本轮在上述干净的实际 main 上再次使用 Node 24.22.3 执行：

- `FORGELAB_G4_PRODUCT_PUBLIC="$PWD/web/public" node --test web/tests/g4-supervisor.test.mjs web/tests/g4-asset-catalog.test.mjs`：46/46，无跳过，exit 0。
- `node --test runner/contract/tests/*.test.mjs`：341/341，无跳过，exit 0。
- `node scripts/verify-static-site.mjs web/dist`：当前保留的同一受测构建产物 inventory 验证通过，与 PR #53 本地 inventory 摘要完全一致。不是本轮重新构建或重新运行全部浏览器测试。

私有 Sprite `g4-exit-audit/` 新证据 SHA-256：

- final-exit-web.log：`97519fa60a74b127aa3a3941d3252983046820cffa1dd4a32aabdc6743e75fdd`
- final-exit-g1.log：`ea30fcc8d5c892ff6a948b0741c6c382c843ff6a575aaf4b55b63ca77ba3eb5a`
- final-exit-inventory.json：`ae57675efc557fb49f15d01560f7963ce9300c645909d8ef75470da14e15f257`

## 3. Issue #46 技术退出条件

### G4-A：六字段请求与单活动 admission — PASS

`web/src/runtime/product.mjs` 构造唯一 v2 请求；`supervisor.mjs` 使用权威 `runner/contract/validation.mjs` 的请求校验和错误映射，在创建 Worker 前拒绝旧协议、未知 revision、非法路径/超限、重复 edit、RUN_BUSY。实际 Host 回归覆盖上述请求与优先级、单活动保留和 fresh run。PR #53 补齐三个关联字段共九个非法 Unicode 子场景：一个 failed/REQUEST_SCHEMA、合法身份保留、无 Worker 创建或终止、admission 不占用。现行完整 CI 和本轮复跑均通过。

### G4-B：终态、取消/超时与清理边界 — PASS

Host Supervisor 单调时钟、终态 latch 和 Host 派生结果。测试覆盖取消与 deadline 同观察点优先级、Worker loss、非法/重复消息、迟到证据、显式 Guest stop/Worker terminate 失败及 cause_reason。PR #52 修复从 running 至终态交付的耗时统计，包含实际清理等待，不改变 deadline 语义。当前浏览器真实运行取消后 fresh run、实际执行中 deadline、实际输出 overflow 均通过；native decoder 原始日志两分片均记录 writes=1、active=0、readerReleases=1、writerReleases=1、cancels=0、两锁 false。强制 Guest stop unconfirmed 是契约允许的观察边界，不声称物理 OS 资源回收。

### G4-C：真实固定制品、Guest 工作区、编译图和证据 — PASS

固定 Registry、verifyBinding → verifyArtifact、Worker 独立 Registry 授权、实际固定 Go/Unkernel 校验、Guest 文件读回及源码/fixture 只读、固定非特权测试身份、授权编辑、实际 compile/link/test、64 KiB 原始输出及 Host 证据校验已经接入同一管线。

当前主线 browser (0) 原始真实 Guest 集成 13/13 的记录：

| 场景 | 结果及关键证据 |
|---|---|
| errgroup starter | 4 个编译单元和 1 个链接目标成功，实际 test exit 1；4 failed、1 passed，TEST_EXIT |
| 独立真实多包 | 7 个编译单元、2 个链接及测试目标全部成功，exit 0、5/5 checks |
| 制品篡改 | ARTIFACT_DIGEST；Guest not_started，所有阶段 not_run |
| 多包编译中取消 | ABORTED；已开始单元 interrupted，Guest stop unconfirmed |
| 多包重新运行 | 7 个编译单元、2 个测试目标、5/5 checks，exit 0 |
| errgroup solution | 4 个编译单元、1 个测试目标、5/5 checks，exit 0 |
| 语法错误 | COMPILE_SYNTAX |
| 未绑定 import | IMPORT_UNBOUND |
| 构建约束变化 | EDIT_CONSTRAINT |
| 错误 package | EDIT_CONSTRAINT |
| 实际 product Worker 未注册合法候选 | RESULT_INVALID；Guest not_started |
| 实际 product Worker 同身份矛盾 binding | RESULT_INVALID；Guest not_started |
| 实际 product Worker 合法解答 | 4 个编译单元、1 个测试目标、5/5 checks，exit 0 |

13 项每次均实际 constructed=1、terminated=1、active=false，固定预算 768 MiB、1 vCPU；实际 Guest 执行不切换宿主后端。多包使用隔离 loopback 固定测试 Registry、复用同一 Worker/Guest 实现，不是公开产品注册。未注册/矛盾授权与合法执行的汇总标志为 NEGATIVE_AND_REGISTERED_POSITIVE_PASS。真实工作区验证和既有故障注入细节见 [PR #48 审计](g4-workspace-closure-20261211.md)、[PR #50 审计](g4-worker-registry-20261211.md)。G5 中 Stage 01/05 的实际 Guest 验收不在本次范围。

### G4-D：唯一活动执行路径、工作区及离线迁移 — PASS

当前源码检索确认 `web/src/runtime/product.mjs` 唯一产品 Worker 构造入口；`worker-v2.mjs` 调用 `verified-guest.mjs`；后者创建固定一次性 Unkernel Guest。仅保留 `runner/contract/contract.md`；旧 host/guest/compiler/protocol 文件、旧 v1 contract、build-go-lab.py/sh 均不在当前 tree。活动入口检索无旧运行时引用，`scripts/verify-static-site.mjs` 中旧路径/fixture.test 字样仅为禁止旧产物的负向验证。历史资料保留。

当前产品 catalog 是唯一 errgroup/v2，现有产品编辑界面仍绑定这一实验及其一个授权文件；通用 Supervisor/Worker 按 Registry 与完整 module/edits 运行，不声称多实验 UI 或 Stage 01/05 已注册。G5 应以同一 Builder/Runner 完成首批实验验收，不能用 G4 私有多包测试替代产品验收。

本地静态 inventory 40 文件、47,237,971 字节，仅 worker-v2；Manifest `08b148cf77e2ef5e8b3d9b70446be371946f27d2948e1bb617dad860f0af77fd`、artifact `a26e316450815efbb66e01ebb5080d242a971b42783fa0362e3804942cf45e55`、base module `0df5ea4217806d10584abcb97ec2b38a8c47977a3f76b998fcdcd8ff3bd8e64b` 与受测构建一致。实际主线归档 [静态制品](https://github.com/bruceblink/forgelab/actions/runs/48806623435/artifacts/16534679401)，未部署。

26/26 产品浏览器覆盖实际运行/错误、11 项存储恢复、历史导出保留；完整 HTTP loopback 离线矩阵原始日志最终 test=PASS，含 5 次真实 Guest accepted、首次安装失败/重试、冷启动、缓存缺失/损坏拒绝、更新和崩溃恢复。PR #51 已处理 fallback-only reset；主库暂不可访问时不虚报删除。不声称跨存储原子性、跨标签强一致性或真实 HTTPS/Pages 验收。

## 4. 审查闭包与交付边界

本轮重新读取 PR #45、#47–#53 的 review threads、reviews、历史验收评论。唯一曾打开的 #49 fallback-only reset 线程已由 #51 修复并标记 resolved；未发现新增未解决实质意见。已合并增量的验收链：[参考 #45](https://github.com/bruceblink/forgelab/pull/45#issuecomment-7576208029)、[核心 #47](https://github.com/bruceblink/forgelab/pull/47#issuecomment-7587204817)、[产品/资源闭合 #48](https://github.com/bruceblink/forgelab/pull/48#issuecomment-7610938660)、[存储恢复 #49](https://github.com/bruceblink/forgelab/pull/49#issuecomment-7614248717)、[Registry #50](https://github.com/bruceblink/forgelab/pull/50#issuecomment-7616306126)、[重置 #51](https://github.com/bruceblink/forgelab/pull/51#issuecomment-7619978827)、[耗时 #52](https://github.com/bruceblink/forgelab/pull/52#issuecomment-7621636066)、[请求拒绝 #53](https://github.com/bruceblink/forgelab/pull/53#issuecomment-7624547961)。现行审查为开发会话限定范围审查，不是人类批准、外部独立安全认证；未调用或依赖 Codex。当前代码树的完整主线 CI 已复验。记录 PR 只更新本文件及开发计划，不改运行时代码、契约、环境锁、依赖、CI 或发布规则。

结论：以上四类 G4 技术条件均有实际证据，未识别新增 G4 退出阻塞。记录 PR 完成审查、适用 CI、Rebase 及合并后核验后，可关闭 Issue #46 并按唯一计划进入 G5；第一项仅 errgroup 实验真实验收，不提前注册其它实验。G5/G6 NOT_STARTED，CORE_FROZEN 未达成。未证明物理资源回收、通用沙箱防逃逸、所有权限逃逸不存在、实际 HTTPS/Pages/Keystone、数据库物理持久性或正式发布部署，不把这些未测范围误报为通过。
