# G4 真实 Guest 输入接线参考（2026-12-10）

状态：**REFERENCE PASS / NOT RUNNER v2 ACCEPTANCE**。依据 G3 已验收主线 `2e9a235c6e629bb31d021bb9c9f2002079996562`，Git Tree `33590e53d53481617e21b51ee61200a0214ce6b1`。PR #44 已 Rebase 合并，两套主线 CI 均通过。

本增量仅增加开发期参考测试及验收记录，不修改活动 Runner、不启动平行实现。dot 仍为唯一活动运行时代码写入者；未独立确认其实际接收或当前工作树。

## 真实输入及环境

- 使用 G3 已验收的 errgroup 私有候选，两次独立冷缓存输出。Manifest SHA-256：`079bb69e61d3d45f47bfab485360527d9c5fb2421868dac0907e0b7632d8c570`。
- artifact SHA-256：`510323006cb6c5b6bab326a59c80cafdbc0ec62f312e802365ad0b5293081e6a`。
- 原始 Module SHA-256：`0df5ea4217806d10584abcb97ec2b38a8c47977a3f76b998fcdcd8ff3bd8e64b`。
- 实际 Node 24.22.3、Chromium 159.0.8154.6；Unkernel 固定 SDK 的 21 个文件逐字节核对来源清单，固定 kernel 摘要通过。独立 loopback 测试源，不加载实际产品。
- 在专用 Worker 内调用现有 G1 verifyBinding、verifyArtifact；只将已验证文件副本交付给一次性 Guest。无新协议或数据校验器。

## 实际验收结果

两次独立启动 Chromium 和 Worker，使用 Unkernel Linux ARM64、配置 768 MiB、单 vCPU、禁止内存 fallback；观察到 aarch64、1 个 processor、MemTotal 763004 KiB。

| 检查 | 每次结果 |
|---|---|
| 固定制品展开容量 | 92,244,150 字节 |
| Guest 私有输入实际 SHA-256 读回 | 149/149 文件 |
| 向只读挂载写入 | exit 1，拒绝 |
| 实际 compile -V=full | compile version go1.27.4 |
| 实际 link -V=full | link version go1.27.4 |
| 固定普通编译单元 | pkg:github.com/bruceblink/forgelab/experiments/go-errgroup-cancellation/internal/acceptance |
| 实际编译进程终态 | exit / 0，stdout/stderr 已排空 |
| 生成 archive | 150372 字节 |
| Guest stop | stopped，已观察 |
| Worker terminate | 已调用 |

两次编译 archive SHA-256 相同：`86f567d4b63116c810a50f082b46fba76c06135d2f4e7f60a2a4944a06962ae1`。两次各 149 项，合计 298 项文件读回；测试观测到的外部请求、未允许资源请求和页面错误均为零。该观测不等同于完整网络隔离或 OS 资源回收证明。

真实负例：复制私有候选，在 part-00.bin 内翻转一个字节且保持长度不变；固定 chunk 摘要不匹配，参考探针在创建浏览器及 Guest 前拒绝。原始候选保持不变。

机器记录见 [g4-guest-input-reference-20261210.json](g4-guest-input-reference-20261210.json)，包含两次实际结果、探针源码及原始日志摘要。原始日志保留在授权 Sprite 私有持久化目录，不上传候选二进制。

## 复跑

使用已验收的 G3 私有候选、经固定来源清单核验的本地 Unkernel SDK、仓库现有 Playwright 1.65.1 和冻结 Chromium。仓库根目录运行：

```sh
node web/tests/g4-guest-input-reference.mjs \
  /path/to/private-g3-errgroup-candidate \
  /path/to/pinned-unkernel-sdk
```

使用独立可信开发环境的既有 Playwright 安装时，可显式设置 FORGELAB_G4_PLAYWRIGHT_ENTRY 为其 index.mjs 绝对路径。探针仍检查实际 Node 和 Chromium 版本。私有候选必须与 G3 记录的 Manifest 身份完全一致。该独立参考探针未加入默认 CI；正常 CI 继续执行现有门禁。

## 下一唯一实施任务

由 dot 核验实际主线、执行环境、独占运行时代码写入权及在途任务，接入唯一 Host Supervisor 的 v2 请求/单活动运行/终态 latch，随后按唯一 Runner Contract 接入固定 Registry、Manifest/制品验证、Worker、Guest 私有输入、实际完整 DAG compile/link/test 与结果校验。不得保留新的平行运行时或将旧请求、固定测试列表、预编译实验二进制作为最终活动路径。

本参考只编译一个固定普通 unit，未执行完整 DAG、link 或目标测试程序；未验收授权编辑、deadline/cancel、进程丢失、完整输出预算、结果终态、完整清理或缓存切换。G4 尚未完成，G5/G6 未启动。未发布、部署、注册实验、调整环境锁或修改许可证政策。
