# ForgeLab 最小产品闭环

当前验收定义，实施顺序以 [开发计划](../DEVELOPMENT_PLAN.md) 为准；执行语义以 [统一 Runner Contract](../runner/contract/contract.md) 为准。

用户在浏览器选择 errgroup 实验，阅读问题与源码，参考执行、授权编辑、运行失败和正确解答；在真实 Unkernel Guest 内完整 Go module compile/link/test；界面展示唯一终态、阶段、检查项、日志和证据身份；同一输入可重跑，结果可保存和导出。首批平台验收还包括独立真实多包内外测试样例和 DBL-1 Stage 01/05。

全部新版验收项当前未关闭：契约/schema/固定向量、来源闭包、通用 Module Builder、唯一 Runner、真实正负向浏览器矩阵、旧路径退役、版本绑定与本地历史。旧版 UI、生命周期、IndexedDB、离线基础能力已实现或历史通过；不能直接计入新路径。历史记录见 [原 MVP 文档](https://github.com/bruceblink/forgelab/blob/935483de34016424a6efdf7d4073358550ab4c15/docs/mvp.md)。

当前只完成平台基础闭环，G6 通过后冻结核心。此后只按统一契约新增实验，不再推进多语言、远程执行、订阅或平台功能扩张。环境锁不等于 Runner 验收；生产鉴权、离线及源码分发门禁保持有效，不提前宣称已发布。
