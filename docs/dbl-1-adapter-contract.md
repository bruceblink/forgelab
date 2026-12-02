# DBL-1 固定适配器契约

版本：DBL-1/design-v1  
状态：设计与可行性审查；尚未注册实验，尚未执行 Unkernel Guest。

## 目标

DBL-1 的第一切片只定义 Stage 01 Memory KV 和 Stage 05 Table/Schema/Codec 的固定适配器边界。ForgeLab 负责运行和证据，`go-sqldb` 负责实现、阶段源码和固定测试输入。该切片不复制完整仓库、不接受浮动 `main`、不引入通用 Go module builder，也不改变现有 `go-errgroup-cancellation/v1`。

## 固定输入

每个适配器由版本化 manifest 绑定，运行请求只能引用已登记的 `experiment` 和 `revision`：

```json
{
  "schema_version": 1,
  "experiment": "go-sqldb-stage-01-memory-kv",
  "revision": "v1",
  "source": {
    "repository": "bruceblink/go-sqldb",
    "stage_tag": "stage-01-memory-kv",
    "commit": "66c799227429ca9b52a291413614dd8b79a61bf1",
    "tree": "<immutable tree sha>",
    "license": {"project": "MIT", "provenance": "go-sqldb PR #24 / 513ba4e"}
  },
  "toolchain": "go1.27.4",
  "target": "linux/arm64",
  "unkernel": "v0.3.0-261129-61519ce",
  "artifacts": [{"path": "...", "sha256": "<64 hex>"}],
  "checks": ["..."],
  "limits": {"input_bytes": 65536, "output_bytes": 65536}
}
```

提交到 registry 前必须重新解析 tag 并核对 commit/tree。`<immutable tree sha>`、artifact 摘要和完整 checks 未补齐时，manifest 只能作为设计样例，不能执行。

Stage 05 使用同样结构，但必须额外列出三代行键格式、ordered row/v2 key 固定 hex vectors、Int64 alias identity、duplicate/conflict、CRUD/restart fixture 的来源摘要。固定 vectors 必须来自 PR #19/#20 的历史输入，不能仅由被测代码生成。

## 适配器边界

适配器的输入是已登记 manifest、固定 fixture 和 Guest 临时目录句柄。适配器不得接收宿主路径、命令、环境变量、网络地址、凭据或动态依赖下载。所有 pager/WAL/CRUD reopen 在 Guest 本地临时文件中完成；宿主文件系统不是数据库。

适配器输出必须映射到 Runner Contract v1 的结构化结果：

- `artifact_sha256`、source commit/tree、stage tag、toolchain 和 Unkernel release 必须进入结果元数据。
- 每个注册 check 恰好出现一次；重复、缺失、跳过或输出截断均为失败。
- 错误退出码、artifact 缺失/摘要不符、编译失败、deadline、取消和 Worker 清理失败分别保留可机读原因。
- 浏览器结果是本地学习证据，不是服务端认证、物理崩溃耐久性或生产数据库保证。

## 首个两个实验的验收矩阵

### Stage 01 Memory KV

- 正向：插入后按序读取；读取结果是副本，修改返回值不改变存储；更新覆盖旧值。
- 负向：重复键、未知键和无效请求返回确定错误，不改变其他键。
- 完整性：固定 source commit/tree、manifest 摘要、Go 1.27.4、ARM64、真实 Guest 退出码和输出上限。

### Stage 05 Table/Schema/Codec

- 正向：schema/row 编解码、ordered row/v2 key、Int64 alias identity、CRUD 和 Guest-local reopen。
- 负向：三代格式边界、重复主键、冲突编码、截断/损坏 fixture 必须确定失败。
- 完整性：固定历史 hex vectors、artifact/source 摘要、check 恰好一次、取消/超时后独立 Worker 可再次运行。

## 门禁顺序

1. DBL-0 先完成每个 stage 的 commit/tree、依赖闭包、许可证 provenance 和 artifact 结构证据。
2. 为两个实验生成确定性 adapter/testmain 和静态 artifact manifest；在本地只做构建与静态校验。
3. 增加固定 registry 条目和负向 manifest 校验；未完成真实 Guest 前不标记 `validated`。
4. 在真实浏览器中逐项执行正向、负向、错误退出、输出上限、deadline、cancel 和 Worker 清理矩阵。
5. 记录实际命令、commit、CI、Browser Runtime、资源/时间测量和未覆盖边界后，才能推进 DBL-2。

## 明确不在本切片

不实现 Stage 02–04、Stage 06+、通用 Go module builder、宿主目录访问、远程执行服务、动态依赖下载、生产部署、发布或冻结 tag 修改。
