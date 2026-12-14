# G6 完整产品源码索引

状态：LOCAL SCOPED VERIFIED / REMOTE CI PENDING / G6 PARTIAL。

基线 221af28859a70fb21e917307fb43b3bf4f0fc248 / Tree 7f871b7ca1e7c7614d66454a59b349abb2f09351。[PR #73 最终主线验收](https://github.com/bruceblink/forgelab/pull/73#issuecomment-7685021229)。

本增量移除旧跟踪的 web/public/opensource.txt，安装器在同一暂存、备份与回滚事务内生成完整索引。产品声明内部 schema_version 4 为历史适配器显式声明 origin_root，Builder 必须与固定 SUBTREE 一致。JS 索引从严格解析的产品声明、分发计划、冻结环境及 Unkernel 来源证据生成，覆盖四个审核实验的源码 commit/tree、路径、inventory/Manifest/artifact/base module 摘要，精确依赖归档与后置许可证；静态校验逐字节比较文本并核对生成 Registry 及实际 runner 身份。保留五份 notice 的原字节，不更改 Runner Contract、运行时、资源预算、锁或四候选制品。索引不代表独立 Git 历史认证、完整对应源码或法律合规，亦不授权发布部署。

本地实际证据：固定 Node 24.22.3 新索引5/5、既有声明10/10、notices6/6，共21/21；历史适配器 origin_root 错配拒绝 Python1/1。使用已验收四实验 corpus 实际暂存并经安装器安装固定 SDK、Go/x/sync 及 notices；生成 opensource.txt 6584 bytes，SHA-256 287491f565016ac6eb7ea6590d4987a17cdea50b2ead34f062c7fcb2aa6b1198。对历史真实静态目录的隔离副本替换生成索引后，新静态验证器通过53文件、119992644字节及四 runner；Pages 隔离预览1/1（52.405s，含完整静态索引篡改拒绝）。某些 Sprite 命令 transport_error 后核对真实 inventory；不将本地历史制品复验计作新候选完整源码构建、正式冻结 Python 环境或真实 Guest 验收。

新测试复用现有 contract-reference 与原 Pages 回归，不新增 CI Job。准确 PR/main 四项 CI、真实四候选从源重建和原摘要、五份 notices、完整产品浏览器、真实 Guest、工作区、完整离线与静态归档须通过。索引变化使静态及离线身份变化，须重新验收；G6 整体仍 PARTIAL。下一主题为独立 Git 来源认证与真实新增 module 端到端验收，之后跨版本隔离及核心冻结门禁。保持 WIP=1，不提前 CORE_FROZEN，不发布部署。
