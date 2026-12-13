# G6 声明式依赖归档获取

状态：IMPLEMENTED CANDIDATE / LOCAL SCOPED VERIFIED / REMOTE CI PENDING。

基线 ddc62ec85bfe326e423f9d4ec8b62bdd0d76a03d，Tree 3dec335b20543c81af075f3c3c124f92858b1699。[PR #71 最终验收](https://github.com/bruceblink/forgelab/pull/71#issuecomment-7675299570)。

唯一产品声明给出固定 module_path/version/SHA-256；通用获取器去重并排序，生成固定 Go proxy HTTPS URL 与安全的确定性归档名。严格本地覆盖集合、普通文件与摘要检查；私有临时目录全部验证后才提升。消费者重新核验整个归档集合，历史 x/sync 参数保留。正式 shell 不再持有 x/sync 下载 URL/摘要；安装器兼容旧固定 notices，拒绝新依赖的未审核 notice 集合，静态校验不变。仍保留历史 G3 CI 固定 x/sync 回放下载，新增测试运行于既有 contract-reference 作业，无额外作业。冻结环境不变。

本地专项9/9，覆盖确定性集合、非法描述符/冲突、精确本地覆盖、符号链接、摘要不符、原子输出、下载命令 HTTPS 约束、归档重新校验、旧/新 CLI 路径。真实 HTTPS 获取既有 x/sync v0.7.0 归档26990字节，SHA-256 20b01085240e661bffc7f59383f21b90f112d669784220c6e59c801243216d22，22个ZIP成员，Go h1:YsImfSBoP9QPYL0xyKJPq0gcaJdG3rInoqxTWbfQu9M=；go.mod h1:Czt+wKu1gCyEFDUtn0jG5QVvpJ6rzVqr5aXyt9drQfk=。本地真实固定归档覆盖也通过。Node 24.22.3、Go 1.27.4；本地实际 Python 3.14.4，非正式3.14.11。独立工作树的完整源码重建尝试受 Sprite transport_error 影响，未取得完整 corpus，不计为通过。正式CI须从源重建四候选、验证现有完整制品和生成Registry原身份、全部四项PR/main和真实Guest/离线/静态归档。新增依赖的notice与分发仍待通用化；不新增实验，不发布，不宣称 CORE_FROZEN。
