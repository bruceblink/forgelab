# G2 历史 WAL 原始字节留存（2026-12-09）

状态：**RETAINED / NATIVE REVERIFIED / GUEST NOT_RUN**。仅保留由固定历史 go-sqldb 实现生成的合成测试数据，不复制实现源码，不包含用户数据库、实际生产数据或原始开发日志。不是正式 Registry 输入，也不是 SQLite WAL 或真实 Guest 持久化验收。

- `history19-original.wal`：go-sqldb [PR #19](https://github.com/bruceblink/go-sqldb/pull/19)，commit `28a7f7cac901a5a1837a9d04989c61778ddea09e`，tree `4d91bdf8c59550c9b98d53670c0a92c56bc92b1f`，2501 bytes，SHA-256 `ce3306d62108fee8437329a8e889200c7caf1c5e35caa3ebfe5a77d1a1e46184`。
- `history20-original.wal`：go-sqldb [PR #20](https://github.com/bruceblink/go-sqldb/pull/20)，commit `87c5e1b40bfcfed0658e2b63b303c7168ad17428`，tree `44552994bffd7896b4ae676f22b256695f5282d9`，2475 bytes，SHA-256 `b845e2f82982388b7dd59372b9bc1eca959a1e5a73aeaf15949c4867b19abb5a`。

本次实际从原 G2 隔离开发环境读取 original 与 replay，两组分别逐字节一致。固定 Stage 05 commit `7196d7fdfe513368f12ff87266100bc4945d2f73`、tree `aa947c406017d8fa637f31b5751331cdb3c1f998`，Go 1.27.4 linux/amd64、CGO_ENABLED=0，固定 history_check.go SHA-256 `990e7a937ac576d9447ae14a8777856c0c439bd243bea9821f57e2ee2d734ce2`。仅在一次性副本上执行历史兼容性 verify。两组各 15 行，get/duplicate/update/reopen/delete/reopen、整数别名隔离再次 PASS。原始文件未改变，Stage 05 checkout 复验前后干净。

[原始审计摘要](../g2-source-admission-20261209.json) 保持原字节，仍如实标注原始记录整包未归档；本目录补足两份 WAL 原始输入，不等于全部原始 metadata/test/race 日志已留存。CI 核对固定来源、长度、SHA-256 及负例；本次不在 CI 动态下载数据库源码或改变冻结环境。

```sh
python3 scripts/verify-g2-historical-wal.py
python3 tests/g2-historical-wal.test.py
```

历史源码重新生成方法仍见 [来源审计](../g2-source-admission-20261209.md)。剩余原始日志留存、许可证及对应源码闭包尚未完成。不得以本记录关闭 G2、注册实验或发布制品。
