# G4 产品入口、统一构建与离线迁移验收（2026-12-10）

状态：**LOCAL PRODUCT / STATIC / OFFLINE VERIFIED；CI / REVIEW PENDING**。基线为 PR #47 合并后的实际 main `d95d70e0b9b4b4df5e84b7bfef4729cedc27a6dd`、Git Tree `d3a2aa205086ad1b0be6620b50bfa342ed95cc82`；[主线 CI](https://github.com/bruceblink/forgelab/actions/runs/48553937029) 与 [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/48553936895) 已通过。唯一实施任务仍为 [Issue #46](https://github.com/bruceblink/forgelab/issues/46)。

## 实施内容

- Web 只消费固定编译期 Registry、Manifest 摘要定位的 Module Bundle 和统一 Host Supervisor/Worker。请求严格六字段；工作区按 Manifest 摘要隔离，旧草稿只读保存、导出，不自动执行。
- 共同 reviewed_inputs / Module Builder 生成固定候选。装配前校验实际 SDK、Manifest、Registry、Bundle、教学源码和 upstream notices；生成文件不得以其他 revision、旧 fixture 或宿主程序回退。移除活动旧 Host/Guest/Compiler/Protocol 与预编译实验脚本。
- 静态与离线 inventory format 2 绑定实际 Runner、完整发行身份、Worker、Go、Unkernel、编辑资源。每次缓存安装与读取只使用实际已验证字节。保留完整版本切换与保守清理，不从旧缓存补新版资源。
- 冻结环境锁、Schema、G1 校验组件及依赖锁不变。历史 F3 对应源码候选工具仍只处理历史 format 1，不是新版运行/发布入口；新版对应源码与实际发布另行核验。

## 实际证据

当前重新构建并核验的静态 inventory 为 40 个文件、47,226,250 字节；和此前真实产品及离线验收使用的完整 inventory 完全一致。Manifest `08b148cf77e2ef5e8b3d9b70446be371946f27d2948e1bb617dad860f0af77fd`、artifact `a26e316450815efbb66e01ebb5080d242a971b42783fa0362e3804942cf45e55`；仅一个 worker-v2 产物，无旧运行目录。当前 Node 38/38、冻结环境 18/18、构建图 19/19、离线和静态测试 7/7 通过。此前同一静态 inventory 的实际产品/工作区浏览器 10/10、生命周期浏览器 4/4 通过：Starter 预期失败、参考解答 5/5 通过、篡改和语法错误拒绝、取消后重新运行、60,004 ms 实际运行超时、65,536 字节真实输出溢出。强制结束记录 guest_stop=unconfirmed，不声称物理回收已验证。

最终完整 HTTP 环回离线矩阵再次通过，退出码为 0。包括首次损坏安装拒绝、重试、离线冷重启、更新故障/配额拒绝、跨标签页等待、整代回滚、保守回收、缓存损坏/缺失无网络回退和浏览器崩溃恢复。实际运行使用真实 Chromium 与 Unkernel Guest。原始日志中的预期负例不是测试失败。

早期完整重跑因 Chromium ProcessSingleton Unix Socket 路径超限失败；独立短路径重跑通过。现在测试脚本为浏览器建立短临时目录，即使主语料的 TMPDIR 较深也可正常启动，最终重跑通过。旧 Cache.put NetworkError 在迁移候选中通过同一份已验证字节重建 Response 修复，不声称定位所有底层网络实现原因。

[机器记录](g4-product-cutover-20261210.json) 保留静态 inventory、实际场景、代码摘要与私有日志摘要。生成的 SDK、Bundle、浏览器 profile、原始日志及私有语料不提交。完整远端 CI 与最新提交普通审查是本增量合并门禁。

## 剩余

继续 G4 的实际工作区 fixture 只读保护、Host 验证取消后的资源闭合和其余真实故障/清理证据。未宣称完整 G4/G5/G6 PASS，未注册数据库实验、发布或部署。HTTP 环回离线验收不代替真实 HTTPS、Pages、鉴权或生产交付验收。
