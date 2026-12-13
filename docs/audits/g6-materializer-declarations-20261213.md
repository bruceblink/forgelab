# G6 材料化与固定依赖声明

状态：IMPLEMENTED CANDIDATE / NOT VERIFIED / G6 PARTIAL。

基线 fff3d2a077a7f511a4048b5b9e6270cb8f28d5f9，Tree 3501e285b6cba75b8dbb835e17ce4c835db8f45a。[PR #70 最终验收](https://github.com/bruceblink/forgelab/pull/70#issuecomment-7674448314)。

产品内部声明 v3：repo-module、historical-errgroup、database-checkout 三种受限类型，固定 module_root 与逐模块 ZIP 摘要。新本地 module 采用 forgelab-reviewed-local-module-v1 来源记录和既有完整图输入 inventory；源码准入需要独立审核来源及证据。旧独立模块记录没有嵌入 Git 身份，保留准确历史 SHA、固定路径及 commit/tree 特例。产品遍历全部本地声明；历史私有回放仍保留既有子集。新模块为固定不可编辑。所有本地 source bytes 先经现有完整 inventory 验证，再私有材料化，历史 errgroup 按原转换。

依赖按 (module_path, version) 选择精确归档集合，验证固定 SHA256，保留 Module Builder 的真实 ZIP/go.sum/vendor 验证，并由 stager 比对 Manifest modules。现行 shell 的 x/sync 下载与许可证提取仍需下一增量；当前不声称可任意增加新依赖并发布。保持历史候选摘要、生成 Registry、Runner Contract、平台环境与资源预算不变。

新增 JS 负向回归、Python 依赖选择和新固定本地 module 准入专项。合并门禁为实际四候选重建、准确 Registry、全部四项 PR/main CI，真实 Guest、离线、静态验收。未取得结果前不标记 PASS，不进入 B。
