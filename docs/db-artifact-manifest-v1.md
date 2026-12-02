# DBL Artifact Manifest v1

状态：DBL-0 设计门禁；不是已注册实验，也不是可执行 artifact。

## 目的

Manifest 将冻结的 go-sqldb 来源、ForgeLab 适配器、Unkernel 运行时和实际 artifact 摘要绑定为一个不可变输入。没有完整 manifest，DBL-1 不得注册或执行。

## 必填字段

{
  "schema_version": 1,
  "experiment": "go-sqldb-stage-01-memory-kv",
  "revision": "v1",
  "source": {
    "repository": "bruceblink/go-sqldb",
    "stage_tag": "stage-01-memory-kv",
    "commit": "<40 lowercase hex>",
    "tree": "<40 lowercase hex>",
    "license": {
      "project": "MIT",
      "provenance_commit": "513ba4e"
    }
  },
  "toolchain": {"go": "go1.27.4", "target": "linux/arm64"},
  "unkernel": {
    "release": "v0.3.0-261129-61519ce",
    "kernel_sha256": "<64 lowercase hex>",
    "archive_sha256": "<64 lowercase hex>"
  },
  "artifacts": [
    {"path": "relative/path", "size_bytes": 0, "sha256": "<64 lowercase hex>"}
  ],
  "fixtures": [
    {"id": "stable-check-id", "path": "relative/path", "sha256": "<64 lowercase hex>"}
  ],
  "checks": ["stable-check-id"],
  "limits": {"input_bytes": 65536, "output_bytes": 65536}
}

## 校验规则

- 只接受 schema_version: 1、固定实验 ID 和固定 revision。实验 ID 不得来自宿主路径或用户输入拼接。
- commit、tree 和所有摘要必须是小写十六进制；不得使用 main、短 SHA、占位符或未解析的 tag。
- stage_tag 必须解析到 manifest 中的 commit，并在构建/运行前重新核对 tag 没有漂移。
- 所有 path 必须是相对路径，使用 /，拒绝空路径、绝对路径、.. 和重复路径。
- artifacts、fixtures、checks 必须非空；每个 check 只能出现一次。清单排序必须稳定，摘要计算必须覆盖清单字节本身。
- size_bytes 必须等于实际字节数；下载、动态依赖、外部网络和宿主目录不属于 manifest 能力。
- license.provenance_commit 只说明项目级 MIT 来源，不覆盖第三方依赖和源码分发义务。冻结 tag 内没有 LICENSE 时，结果必须保留这一差异。
- 任何字段缺失、摘要不匹配、未知字段、重复键、超过既有 Runner 预算或 fixture 损坏，都返回结构化失败，不得降级为成功。

## 结果绑定

Runner Contract v1 的 terminal result 至少要保留 experiment、revision、source commit/tree、stage tag、manifest SHA-256、artifact SHA-256、toolchain、Unkernel release、check 状态和实际退出码。浏览器结果仍是本地学习证据，不是服务端认证或物理崩溃耐久性证明。

Stage 05 的 manifest 还必须列出三代行键格式、PR #19/#20 固定 hex vectors、Int64 alias identity、CRUD/restart 和 duplicate/conflict fixtures 的来源摘要。未完成这些字段时，不得将 Stage 05 标记为 validated。

## 证据状态

当前 DBL-0 只完成来源与 commit/tree 的静态核对。本文定义下一门禁，不声称已有 artifact、真实 Guest 运行或性能测量。
