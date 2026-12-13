# G6.1 — 已审核实验声明与展示数据分离候选

状态：LOCAL VERIFIED / G6 PARTIAL / NOT CORE_FROZEN / NOT DEPLOYED。

前置准确主线 d66495d7a5d28dbf45436bb61d842c623bff3995 / Tree 4e08f12c6b81db57a4c92b451ee0f88ab173357b。[G5 正式退出回执](https://github.com/bruceblink/forgelab/pull/66#issuecomment-7668655191)；[CI](https://github.com/bruceblink/forgelab/actions/runs/49082720237) 与 [Browser Runtime](https://github.com/bruceblink/forgelab/actions/runs/49082720300) 五项作业全部成功。无其他开放 PR，独立临时工作树从该 SHA 创建。

## 本次边界

- 新增 [有序产品声明](../../experiments/product-registry.json) 与严格构建期解析器。声明引用现有已审核证据，不从制品目录自行发现、授权实验；固定 Manifest、artifact、base module、源码 commit/tree、编辑范围和参考解答身份仍须经既有校验。拒绝重复 ID、重复 experiment/revision、重复 Manifest、非法证据路径、错误来源、缺失/错误编辑证据和未审核摘要。暂存和安装仍比较准确生成 Registry，Host/Worker 不加载运行时可变清单。
- 原四实验生成的 catalog.generated.mjs 完整字节保持不变；保持 Runner Contract v2、Supervisor、Worker、Guest、冻结环境锁与离线 Service Worker 不变。页面标题与说明通过声明的 experiment/revision 对应关系静态编译，展示数据不授予执行许可。
- 既有 CI 作业保留，web 作业新增声明校验测试，正向 Browser Runtime 自动发现四实验展示回归。

## 实际本地验证

独立 Sprite 使用冻结 Node 24.22.3 / pnpm 12.24.0；已审核四候选语料及 SDK/notice 从既有开发环境复用并重新核验，不宣称本地从源冷构建。真实四候选集合 7/7（包括重新暂存完整/子集、生成 Registry 完整字节相等、篡改/替换/错误编辑/部分发布拒绝）；声明单元测试 5/5（包含合成新增声明、重复与错误证据拒绝；不把合成声明解释为新增真实实验）；Web 46/46；pnpm install --offline --frozen-lockfile、TypeScript、Vite、静态验证通过。实际 Chromium 1255 对应冻结浏览器安装，四个准确 Manifest 工作台页面标题、说明、选中值、选项数量一致，Playwright 展示测试 1/1。运行时文件未改变；本增量未在本地重新运行完整 Guest 与离线矩阵，正式 CI 必须从固定源码重建并运行原门禁。

## 尚未冻结的边界

G6.1 仅移除暂存选择及展示名称的硬编码。后续须收敛 reviewed_inputs.py 和 build-browser-assets.sh 的固定数据库阶段白名单/checkout，静态来源与 notice 及通用编辑展示、固定测试断言，使用真实独立 module 证明新增实验无需改核心。还须验证跨版本/跨格式缓存、历史结果、鉴权、实际发布与权限边界，建立固定核心 SHA-256 清单和 fail-closed CI 变更范围；保留不可变审核证据与现有 Registry 条目顺序。不得把修改声明或合成测试当作产品准入。G6.1 待完整 PR CI、审查、Rebase、准确主线 CI。未选择正式版本、未建立 Tag/Release、未部署。
