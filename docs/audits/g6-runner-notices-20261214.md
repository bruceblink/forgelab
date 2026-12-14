# G6 Runner notices 声明与静态分发闭包

状态：LOCAL SCOPED VERIFIED / REMOTE CI PENDING / G6 PARTIAL。

准确基线 f6bcabbf173a4bf5f252cec2b0cf737bafc12a16 / Tree 79c84bfe3d5cbfc1c3dda10b8d2160bd78270971。[PR #72 最终主线验收](https://github.com/bruceblink/forgelab/pull/72#issuecomment-7676880875)。

本增量增加 experiments/runner-notices.json 及严格 JS 解析器。Go 归档身份绑定环境锁，依赖归档精确覆盖产品声明的依赖集合，外部源码许可精确覆盖固定 commit；既有后置 MIT 许可记录、原始字节和 Git blob 保留。安装器读取该计划，使用现有 Module Builder ZIP 校验并只提取受审核成员，全部检查通过才写入私有暂存目录；静态验证器核对完整 notice 文件集合、SHA-256 和 opensource.txt 所需准确外部源码/许可链接。现有五个 notice 及 opensource.txt 不改字节。不把许可证来源证明等同完整对应源码或法律合规。

本地实际复验：固定 Node 24.22.3 执行声明及闭包专项6/6；Python 执行真实 Go、x/sync 归档提取、缺失/额外/损坏、摘要拒绝与合成第二依赖专项5/5。实际保留 GO-LICENSE、GO-PATENTS、SYNC-LICENSE、SYNC-PATENTS、SQLDB-LICENSE 五个原始摘要。已有四实验 G6.1 真实静态目录53文件、119988965字节通过新静态验证器；独立 Pages preview fixture 1/1（58.16s）。该静态目录为历史真实制品，不是新候选从源码完整构建。Sprite 某些命令 transport_error 后核对实际生成的完整 inventory；不虚报全量本地环境或产品验收。

新增测试接入现有 contract-reference 作业，不新增 Job；隔离 Pages fixture 只复制声明及所需证据。正式准确 PR/main 四项 CI 必须从固定源重建、保留既有四候选及五份 notices 摘要，并通过真实 Guest、完整产品浏览器、工作区、离线、静态校验与归档。Runner Contract、工具链、依赖锁、资源预算不变。下一主题为完整产品源码索引生成与独立 Git 来源证明、新增模块真实验收；不提前 CORE_FROZEN、不发布部署。
