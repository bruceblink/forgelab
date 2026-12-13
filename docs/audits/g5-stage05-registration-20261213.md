# G5.4 第三增量：Stage 05 正式产品注册候选

基线：0c2334f5e50fa5c1f3deb1375fb418d05f3e4472。前置 [G5.4.2 准确主线验收](https://github.com/bruceblink/forgelab/pull/64#issuecomment-7666033286) PASS。本增量状态：LOCAL PRODUCT CANDIDATE PASS / G5.4 PARTIAL / NOT DEPLOYED。

## 实施边界

正式构建从冻结 Stage 01 与 Stage 05 checkout 重建全部四个候选。唯一产品 Registry 增加固定 go-sqldb-stage05（editor=null），原有三个目录项逐项完全一致。保留固定来源、G3 制品身份、同一 Module Builder、Runner Contract v2、Worker、Unkernel、Go 1.27.4、format 3 离线机制及权限边界。冻结历史 Stage 05 源码无 LICENSE；继续采用此前已审核的独立 MIT notice，并追加固定 Stage 05 来源索引。不改写上游、Manifest 或许可证内容。没有生产部署、发布或版本号变更。

## 实际本地验收

本地产品使用此前已审核的四候选制品，重新核对全部制品身份、构建时 Registry 及安装。正式 CI 必须从固定源码重建，不将本次制品复用称为新的冷构建。Node 24.22.3、pnpm 12.24.0、Chromium 159.0.8154.6；实际 Guest Go 1.27.4。Web 46/46、制品集合 7/7、工作区 1/1、Stage 05 实际产品 Worker/Guest 5/5、离线集合 6/6、Stage 05 产品加载期限与重跑 1/1、平台冻结规范回归 18/18、TypeScript/Vite/静态校验通过。实际本地 Python 为 3.14.4，非冻结 CI 3.14.11。

Stage 05 产品 Worker 正常执行 97939ms、取消后重跑 91138ms，均 exit 0、21 编译单元/7 测试目标/47 检查通过，编译与测试二进制摘要一致，输出均 34683 bytes 未截断。合法制品的未注册 revision 拒绝，制品篡改拒绝，编译取消按契约 guest_stop=unconfirmed（不宣称物理资源回收）。四工作区隔离、跨身份导入拒绝、刷新保存恢复、其他实验重置不影响 Stage 05，实际 Stage 05 UI 运行 99892ms。加载期限 1000ms 的实际产品负例在 1010ms 返回 DEADLINE，Guest 未启动，随后 94096ms 完整重跑通过且历史刷新恢复。

四实验同一离线发行实际运行全部退出码 0，Stage 05 96452ms，17 个 Manifest/chunk 资源校验，三个固定实验的损坏缓存分别在 Guest 启动前拒绝。应用资源网络请求与成功网络响应均为零，19 个 Service Worker 更新探测被服务端阻断。实际静态候选 53 文件 / 119987350 bytes；离线候选 56 文件 / 120017723 bytes，低于 256 MiB 限制。冻结 120000ms / 768 MiB / 1 CPU / 65536 bytes 输出限制不变；峰值 Guest 内存未测量。本地时长不是跨机器性能保证。组合测试 harness 期限由 240000ms 调整为 420000ms，以容纳四次独立运行及负例，不改变单次 Guest 期限。

[机器记录](g5-stage05-registration-20261213.json) 记录实际终态、成功编译及测试摘要、全部 47 项检查、工作区/离线/加载期限实测与日志摘要。新增产品生命周期矩阵沿用固定多包测试，覆盖 Stage 05 取消、期限、缺失与损坏资源；本地单独运行期限用例，完整 Playwright 套件及另两项新增 UI 用例、原有 19 项集成、HTTP 离线矩阵与源码重建由正式 CI 复验。既有门禁保留。待普通审查、完整冻结 PR CI、Rebase、准确主线 CI 和退出回执；不提前标记 G5.4/G5 PASS 或进入 G6。
