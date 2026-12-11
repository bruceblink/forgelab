# G4 实际工作区只读保护与 Host 验证资源闭合（2026-12-11）

状态：**LOCAL TECHNICAL VERIFICATION PASS / CI AND REVIEW PENDING**。基线为 PR #48 的原提交 `f671d2afe2a74fddfa46aa13fdcc28f16d593663`，Git Tree `a10f145b2121c544a90c62d0242dea7dc2777093`。原提交五项 CI 已通过，但普通自动审查返回无法完成，不能视为验收通过。本次同属 G4 的必要修复在唯一 PR #48 内提交，要求新精确提交重新通过全部 CI 和普通审查。不改变环境锁或建立第二 Runner。

## 实施与证据

- G1 `verifyArtifact` 接收可选 AbortSignal。在实际 chunk/文件摘要、TAR 读取及配方校验的观察点停止验证。停止新压缩输入，排空已经进入原生解码器的输出，等待 reader/writer 解锁；取消期间不返回制品字节。Host Supervisor 保留单活动 admission，直到实际解码关闭完成；不把 Worker terminate 调用当作 Host 解码已完成。
- 实际 Guest 私有源目录在授权编辑检查后重新挂载为只读。对 go.mod 及实际 fixture 执行写入拒绝验证，使用独立可写路径作阳性控制，再对全部有效文件进行实际 SHA-256 读回。固定真实 fixture：`src/report/testdata/expected.txt`，8 字节，见机器记录。
- 一次性 Guest 内创建固定非特权账号 forgelab-runner（UID/GID 65534），不修改宿主用户。验证实际 uid、有效和允许 capability 为零、fixture 可读不可写、私有临时目录可写。只有实际测试程序使用该身份，可信预处理/编译工具仍在 Guest 内执行。该检查不证明所有权限逃逸均不存在。
- 现有冻结版本不变：Python 3.14.11、Node 24.22.3、Chromium 159.0.8154.6、Go 1.27.4、Unkernel v0.3.0-261129-61519ce。制品、Manifest、Registry 不重绑；单 vCPU、768 MiB、64 KiB 输出预算不变。

## 本地实际验收

独立核对五个修改源文件、原始日志、完整补丁和局部 Git Tree；受测代码树 `a470a536b2945b288cd313b80c841c41cde0f338`。本轮重新运行 G1 341/341、Web 41/41（含 Supervisor 30 项）、真实 Chromium/Unkernel 核心集成 10/10。真实 multi-package 和 errgroup/v2 参考解答均成功；Starter、篡改、非法编辑及取消按固定预期产生终态。

本地已完成真实浏览器原生解压取消测试：第一个实际 write 后设置测试完成屏障，取消后 Worker 退出，但 admission 和 UI 保持占用；屏障释放后 reader/writer 各解锁一次，未调用危险的 readable.cancel，随后可正常重跑。不是虚构 Guest 输出或替换原生解压器。生命周期复验 4/4，实际运行 deadline 60,004 ms，真实输出溢出保留 65,536 字节。取消后的 guest_stop=unconfirmed；不声称正常停止或物理资源回收。

同一静态 inventory 40 个文件、47,229,854 字节；实际完整 HTTP 环回离线矩阵退出 0，五次真实 Guest 接受，首次损坏拒绝、冷启动、更新/配额失败、双标签页隔离、整代回滚、缓存篡改/缺失无网络回退和浏览器崩溃恢复均完成。完整 HTTP 回归不代替实际 HTTPS 或 Pages。历史旧产物不参与执行。

[机器记录](g4-workspace-closure-20261211.json) 绑定原始代码、日志、inventory 和实际结果。新一轮真实 Guest 调用曾出现 Sprite transport_error；恢复后读到完整 10/10 原始记录，测试进程已结束。只按已恢复的完整证据记为通过，不重复启动或伪造结果。原始日志和制品留在私有环境。

## 交付边界

PR #48 新提交须通过全部 CI、普通代码审查及 Rebase 合并，并核对合并后主线和完整 CI，再决定 G4 退出。G4 仍为 PARTIAL，Issue #46 保持开放；G5/G6 未启动。未发布、部署、注册新实验；未改变 Unkernel 或其他冻结配置。
