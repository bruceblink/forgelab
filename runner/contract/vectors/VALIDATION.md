# ForgeLab Unified Runner Contract v2 — 向量验证记录

以下是 2026-12-03 独立设计评审包的历史验证记录。文档对齐前重新核对 main 仍为 `cc847de971aa71961d764e050a98b64830fab1a4`。未重新执行真实 Guest；实现前需核对当前 main。

## 本轮实际检查

- Python 重新生成完整合成 Manifest、固定 Guest recipe 路径、压缩制品与 SHA-256。
- Node.js v22.16.0 独立编码：基础字节级向量 4/4；完整 Manifest 向量 4/4（逐字节比较、SHA-256、module digest、制品和 chunk 摘要、拓扑及 check ID）。
- Node.js 合成请求/编辑向量 13/13，包含旧协议拒绝、重复路径、固定实验拒绝编辑、未授权路径、超限、编辑顺序置换及无操作等价。这里只验证请求 admission 和摘要投影，不验证源码编译。
- Python 检查 4/4 合成归档文件清单、长度与 SHA-256；双 chunk 拼接已由 Node 验证。
- 新基准 Manifest canonical bytes：10454；SHA-256：`767b0dd21c3726c8649baf11486d80c07ea9a650496d795b8c683568b72b5548`。
- 基准原始 Module SHA-256：`370aad1e8b75fd0fd3cbf200696c98a0c9af49e7f71aa37326c463333e6bc330`。
- 基准 artifact SHA-256：`19ce5ce25fc86c56dfe23275ee027a0f4fa9f53a2bd432513738321a5a99ef00`。

## 已定义但本轮未执行生产实现的场景

- 39 个 Manifest 严格解析/结构/图负向场景（包含上一轮的 16 个原始 JSON 解析向量）；本轮未重新执行全部负向解析。
- 41 个阶段错误与生命周期/编辑故障映射，尚未在实际 Runner 故障注入。
- Stage 05 固定历史行键向量沿用已核对数据；本轮没有重新运行历史行键公式，也没有生成历史 WAL 二进制。
- Go 1.27.4 ARM64 Unkernel Guest compile/link/test、真实 Chromium、DBL-0 来源/许可/实际依赖闭包及资源测量均未执行或闭合。

## 使用方法

在独立评审包 ForgeLab-Unified-Runner-Contract-v2.zip 内，先阅读仓库现行 `runner/contract/contract.md`，使用 `node verify-vectors.mjs` 复核合成正向字节/摘要与有限请求/编辑向量。`verify-vectors.mjs` 是审查用独立算法对照，不是生产严格 JSON/Manifest/Go 解析器或真实 Runner。其通过不代表生产实现完成。`vectors/manifest-vectors.json` 中所有 expected 是固定预期；不得从被测实现重新生成。raw_json/raw_hex 直接送入原始解析器；fixture_mutation 以 manifest-fixture.json 的原始数组顺序定位；隔离深层故障时更新测试专用 registry 绑定，不关闭验证。

合成归档的 tool/archive 为占位数据，不能执行、注册、发布或作为真实依赖证据。历史行键向量沿用旧审查时已核对的固定来源，未混入旧 Runner 协议。原有设计稿不是当前实施规范。

独立评审阶段未修改仓库。文档对齐 PR 将基础 codec/原始解析及历史行键固定向量纳入 Git；完整合成 manifest、其余 39 个解析/结构/图负例中的结构/图部分、41 个错误映射、13 个请求向量及制品、对照脚本仍需由 dot 从评审包导入并完成 G1 验证。该评审包的本地验证记录不是本 PR 的 CI 或真实 Guest 验收。

## 仓库导入边界

本目录的 `canonical-vectors.json` 是 4 个基础编码及 16 个原始解析固定向量；`stage05-row-key-vectors.json` 是原始历史字面量。完整基准 Manifest（10454 bytes）和其他向量尚未提交。不要根据上面列出的摘要反推/重造预期；须导入原始固定文件，核对摘要后执行严格 parser、schema、graph 和映射测试。G1 未完成。新运行时不得在此之前标记实现通过或发布。

## 2026-12-07 独立复核与恢复缺口

使用精确主线 `935483de34016424a6efdf7d4073358550ab4c15` 的固定 20 个向量，在 Go 1.27.4、Node v24.22.1 和 Python 3.13.17 中分别验证。三种实现各通过 20/20（共 60 次），四项 canonical bytes/SHA-256 和十六项原始 JSON 错误码一致。原始日志、源码和摘要见 [独立参考证据](g1-reference-20261207/README.md)。保留的副本是当次输入证据，CI 与父目录唯一固定向量比对，不能成为另一套规范。参考脚本只用于有限向量审查，不能作为生产 parser。

原始完整 v2 评审包尚未恢复；找到的旧版向量不匹配现行基线，不能替代原件。若确实无法恢复，须独立构造并评审新候选基准、覆盖矩阵与固定预期，明确替代关系，不改写上方历史摘要。G1 未关闭；生产 parser/schema/registry/graph、完整向量和真实故障验证仍待实施。G2–G6 不提前标记通过。

## 2026-12-07 G1 新候选基线（独立评审，不替换历史）

[候选基线与复现方式](g1-candidate-20261207/README.md) 提供独立构造的合成 Manifest、固定规范化字节和摘要、两 chunk 制品、结构/图/请求/错误映射向量、机器可读 Schema 与数据校验组件。本地 Node 176/176；Python 独立结构、固定字节、28 个文件及 8/51 错误映射复核通过。原始完整 v2 包仍未恢复，新候选摘要 `006997a763a194edf62395255c3a7007328a65f4d6462d702da82ec65393979c` 与历史 10454-byte 基线明确区分。既有向量不变。该候选须经审查确认替代范围；不是可执行制品、实际 Guest 验收或 G1 完成。余下生产集成和覆盖缺口见候选 README。

## 2026-12-07 源码覆盖回归（Issue #37）

PR #36 已合并，但遗留 [P1 源码覆盖问题](https://github.com/bruceblink/forgelab/issues/37)。新增独立固定向量 `g1-source-coverage-20261207.json`，覆盖未引用普通源文件、测试文件、未列 package 和未证明的非活动源码。每个向量使用独立 Python 计算的重新绑定 Manifest 摘要；原始合成制品和既有向量不变。基线旧校验器对四项拒绝测试实际失败；修复后的候选校验器拒绝未引用的 `source` Go 文件，原 176 项与新增六项合计 182/182 通过，独立 Python 复核通过。仅 fixture-role 输入不作为活动编译输入。真实 Go metadata、活动文件选择及合法排除的 provenance 仍须 G2/G3 核验；未证明的排除一律失败关闭。不新增协议字段，不将该候选修复解释为 G1、G6 或真实 Guest 验收完成。

证据见 [平台冻结验收记录](../../../docs/audits/platform-environment-20261207/README.md)。

## 2026-12-07 注册结果与原始测试证据补充

参考主线 `8107a6143798471612811ac968089ab47207b5ff`，PR #38 已合并，合并后两项 CI 全部通过。新增 `g1-result-evidence-20261207.json` 是独立固定的合成结果/原始字节向量，不是旧评审包原件或实际运行证据。其 14 组字节/范围/期望检查覆盖跨 package 同名测试、编译日志隔离、CRLF、UTF-8 修复、未注册检查、缺失/重复/失败/跳过、部分行和截断。Node 新增 68 项（总计 250/250）通过；独立 Python 对照 14 组原始字节与固定结果结构通过。见 [本轮证据](g1-result-evidence-review-20261207/README.md)。

保留历史固定 Manifest/制品/基础向量的全部原字节。当前补齐结果及日志一致性部分，不宣称恢复原始 2026-12-03 全量向量或关闭 G1。实际原始 archive 安全解包及深层负例、替代覆盖范围最终审查仍待处理。实际 Worker 阶段观察、terminal latch、取消/deadline 优先级与 Guest 验收属于 G4/G5。

## 2026-12-08 PR #39 退出码审查修复

[退出码审查证据](g1-result-exit-review-20261208/README.md)：COMPILE_EXIT/LINK_EXIT 必须具有已确认的非零退出码或 -1 信号退出。旧校验器四个 null/0 负例均失败，修复后新增 16 项回归、总计 266/266 Node 测试通过；环境及独立 Python 检查通过。前一评审记录与固定向量保持原字节。G1 尚未关闭。

## 2026-12-08 G1 制品完整性与归档安全候选

参考主线 `a4b94cb0f9405e4c57c7dcf01e84fc887a4c2c94`，PR #39 已合并且合并后 CI 通过。[本轮证据](g1-artifact-review-20261208/README.md)：新增 59 个固定合成 gzip/TAR 向量及信任边界检查，Node 和真实 Chromium 各 60/60 通过；独立 Python 核对全部 59 组外层身份与四个正向文件集。修复合并后的 COMPILE_SYNTAX P1，新增 6 项结果回归，总计 332/332 Node 测试。原始向量、Schema、环境锁和活动 Runner 均未改写。[替代范围矩阵](g1-replacement-coverage.md) 区分已覆盖数据层、需最终审查的 packing/interface 及后续真实证据；不声称恢复历史包或关闭 G1。

## 2026-12-08 G1 分层接口及 Go 独立参考

[接口审查证据](g1-interface-review-20261208/README.md)：基于 PR #40 原候选复现四个失败回归；修复后全部通过，新增七项，总计 339/339 Node 测试。Registry 身份、压缩制品和依赖图验证按明确顺序接线，编辑投影同时检查工作区展开预算，祖先目录大小写冲突拒绝。固定 Go 参考程序及四个重新打包复验已进入 CI。历史向量不重写；源覆盖原测试的请求上限与投影上限分别验收。G1 最终审查和 G0 交接仍未闭合。

## 2026-12-08 G1 gzip 取消审查修复

[取消回归证据](g1-cancellation-review-20261208/README.md)：PR #40 的 P1 审查报告指出 gzip 提前拒绝后的流取消竞态。本地精确旧 head 的 100 次负例压力测试未复现未捕获异常；针对已报告的风险，改为无预读队列、停止标记及显式等待 pipeTo 结束的回收路径。新增固定多块制品及 68 次负例后正常复跑，Node 340/340、真实 Chromium 61/61 通过。历史固定向量与日志不改写。G0 已按负责人确认记录交接，G1 仍需本修复提交的 CI 与普通审查。

## 2026-12-08 G1 原生解压关闭路径复审修复

PR #40 已合并，主线 CI 通过，但复审遗留 P1。移除自定义 ReadableStream pull/enqueue 与 pipeTo 取消路径；使用单一显式写入端，停止新输入后排空已经提交的输出，不调用原生 decoder reader.cancel。新增原生解压器观测回归：旧 head 违反关闭顺序不变量，修复后读写锁均释放且无在途写入。Node 341/341、真实 Chromium 61/61、独立参考与环境复验通过。实际未捕获 ERR_INVALID_STATE 在本地仍未复现，区分关闭路径不变量与报告异常。见 [复审证据](g1-decoder-shutdown-review-20261208/README.md)。保留 G4/G5 的真实资源与 deadline 验收，不宣称 G1 已关闭。
