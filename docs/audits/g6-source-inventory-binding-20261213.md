# G6 来源清单声明与制品身份绑定

状态：IMPLEMENTED CANDIDATE / NOT VERIFIED / G6 PARTIAL。

基线 d4dbc1ca1093dcceddf26c6ed7c1344b57d2fda9 / Tree 961985cb1bac7c6d161110635fd6b1b082c438b3。[CI 优化最终验收](https://github.com/bruceblink/forgelab/pull/69#issuecomment-7673178298)。

原始 SHA-256 由既有 Sprite checkout 计算，并核对该 checkout 与准确基线的四个 Git blob 身份一致；不是本候选完整运行证据。

| 候选 | docs/audits 相对路径 | 原始 SHA-256 |
| --- | --- | --- |
| errgroup-v2 | g2-errgroup-input-20261209.json | fddd89e1ee05119bbd648dbd7a2b58cbfc29cd9c8a0f76733ee0ecce415d1a99 |
| real-module | g2-real-module-20261209.json | 830084af93e2d611d5e7d8ceb3edad99e64fa4cea9434063ea69470fc9e48402 |
| stage01 | g2-inventory-20261209/stage01.json | de704700716efb24b901835ac11876e18385fa90d5b73488190c945391e3e626 |
| stage05 | g2-inventory-20261209/stage05.json | d63b143426b9aec8eda49850872afd286b466e1dd8d4193d2ca2f5c33f44bb6d |

JS 解析器验证路径、字节摘要及固定数据库来源；Python Builder 在实际准入前独立校验并使用同一原始字节；暂存器核对 Manifest 中 provenance/origin.json 描述符，完整 artifact 校验仍验证实际文件。历史证据文件不重写。现有固定本地适配器、历史 G3 回放及统一 Builder 保留，不引入第二套注册或执行器。

验收要求：新增 JS/Python 路径、摘要、来源及 symlink 回归，真实四候选重建和 Registry 字节比较，完整四项 PR/main CI。Runner Contract、运行时、工具链、依赖锁、资源预算不变。不预填 PASS。剩余为本地材料化适配器、依赖/notice 与静态分发、跨版本隔离、冻结摘要和发布门禁。
