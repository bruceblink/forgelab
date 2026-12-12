# G5.3 第二增量：Stage 01 正式产品注册候选

基线：b6d55b10a504ea42c6a25b07064bde269ec036d1。G5.3.1 [准确主线验收](https://github.com/bruceblink/forgelab/pull/61#issuecomment-7650680038) 已通过。本增量状态：LOCAL PRODUCT CANDIDATE PASS / G5.3 PARTIAL / NOT DEPLOYED。

## 实施与边界

默认构建从精确 go-sqldb commit 66c799227429ca9b52a291413614dd8b79a61bf1 取得干净 checkout，复用已验收的源码准入、Module Builder、制品验证、安装与编译时 Registry。Stage 01 为第三个固定实验，editor=null；无授权编辑文件。两个已注册实验的 Manifest、Artifact 和 Base Module 摘要保持不变。使用同一 Runner v2、Worker、工作区和离线 format 3。后续 MIT 许可提交的原文独立复制至 runner-notices/SQLDB-LICENSE，核对长度、Git blob 和 SHA-256，不改写历史源码树或制品身份。

## 实际本地验收

Go 1.27.4、Node 24.22.3、pnpm 12.24.0、Chromium 159.0.8154.6。源码准入和完整三候选重建的六项测试通过；静态装配复用并重新验证原有两个审核制品和新建 Stage 01 制品。Web 46/46、制品集合 7/7、真实工作区 1/1、实际 Guest 集成 19/19、离线集合 6/6；Vite/TypeScript/静态校验通过。完整 CI 冻结工具链复验仍须执行，不将本地 Python 目录名当作版本证明。静态候选 49 文件、95,691,952 bytes；离线候选 52 文件、95,720,159 bytes。唯一 Worker 为 assets/worker-v2-D9_Hb5Ai.js。

[机器可读实际记录](g5-stage01-registration-20261212.json) 保留日志摘要、真实 Stage 01 终态、三个实验的离线运行记录及工作区断言。Stage 01 正常执行与取消后恢复均 3 编译单元、1 测试目标、2 检查通过；真实未注册 alias 被拒绝，实际 artifact 篡改被拒绝，取消 guest_stop=unconfirmed，不宣称物理停止。实际离线三个实验均 exit 0；Stage 01 离线耗时 16244ms，13 个 Manifest/chunk 字节摘要匹配，0 应用资源网络请求、0 成功网络响应，9 个浏览器 Service Worker 更新探测被服务端阻断。两个固定实验的损坏缓存均返回 ARTIFACT_UNAVAILABLE，Guest not_started。修复测试场景污染：先观察失败，再恢复测试修改的单一缓存字节并核验原摘要，之后才导航到下一个独立负例；生产缓存校验不变。旧的两实验覆盖仍保留。

## 未验收

本地未重跑完整产品 Playwright 全套及完整 HTTP 离线矩阵；由既有正式 CI 门禁负责。PR CI、Rebase 后精确主线 CI 和退出回执完成前不标记本增量正式通过，不进入 Stage 05 或 G6。Stage 01 仍为只读固定实验，未提供任意代码编辑。未发布、部署或声明完整对应源码法律合规。
