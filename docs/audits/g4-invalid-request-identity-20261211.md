# G4 非法请求关联字段拒绝路径验收（2026-12-11）

状态：LOCAL CODE PASS / EXACT-HEAD CI PENDING。基线 main `8894b204dad00d1af0d2b6039777212a9836b377`，Git Tree `19640dbeb54639b6974d837e3ffc597c0a389cf4`；[PR #52 主线验收](https://github.com/bruceblink/forgelab/pull/52#issuecomment-7621636066) 已通过。

## 缺陷与修复

Runner Contract §6 要求无效请求只产生一个 failed 事件，能解析的关联字段回填，否则空字符串。validateRequest 已拒绝未配对的 UTF-16 代理项，但 Host 的 requestIdentity 原样回填非法字符串，使 validateEventShape 再次抛出 RESULT_INVALID，实际没有返回任何事件。基线上分别复现 run_id、experiment、revision 三字段的异常。

Host 仅回填 well-formed Unicode 字符串；非法字符串回填空字符串，不以 U+FFFD 替换而合成不同身份。保留原合法关联值、REQUEST_SCHEMA 优先级、现行事件 schema 和唯一请求门禁。未改变 Guest、Registry、制品、资源预算、依赖或冻结环境。

## 实际验证

- Node 24.22.3：新增一个回归用例，覆盖三个字段各三种非法输入（孤立高代理项、孤立低代理项、带前后缀的孤立高代理项），其余合法身份保持不变（包括合法补充平面字符），每次恰好一个 failed/REQUEST_SCHEMA、0 Worker 创建、0 terminate、admission 未占用。基线运行退出 1（第一项断言前即抛出 RESULT_INVALID），修复后全部九个子场景通过、退出 0。
- staged Web 46/46，无跳过；G1 341/341，无跳过；两个测试进程退出 0。
- pnpm 12.24.0：TypeScript/Vite 构建及静态校验通过，退出 0；独立静态 inventory 40 文件，Runner Manifest/artifact/base_module digest 与既有基线一致。
- 本地冻结环境检查未通过：实际 Python 3.14.4，不是冻结 Python 3.14.11，即使安装目录名称为后者。未改 lock、未伪造版本，完整冻结环境及真实 Guest/浏览器/HTTP 离线矩阵须由当前候选完整 CI 核验。上述 Node 测试不等同本地全部环境验收。

## 原始证据摘要

私有 Sprite `g4-exit-audit/`：

- invalid-request-before.log：`881c690344578101db4fa6319bc7d992f601beac10046a6d588c730cec2cee97`
- invalid-request-after.log：`cc0836ff39b0c153fba515aba16a8096a756847962b56fca725a55ee8c91d293`
- invalid-request-web.log：`ca22db15040c02203ad3d2d1c7fb9408c5727f6d689ae9c32588ebf6d884f2f4`
- invalid-request-g1.log：`a22cd4ebd904874b89da204f0357e830fbf6b6c9f7fa44d8986fdc642113327c`
- invalid-request-environment.log：`9126a5fd4b343a7d91f0a9b0ecf6ef6b07d658173971ab356eb0452823fbe0c1`
- invalid-request-build.log：`692266886ec02716df70460eeb128cd1b4ea6443168edc244d3d70e1c1dcbf0c`
- invalid-request-inventory.json：`ae57675efc557fb49f15d01560f7963ce9300c645909d8ef75470da14e15f257`

确切受测源文件：

- web/src/runtime/supervisor.mjs：`a997491b3d5f12e2de3f1c23744db4abf21ce8d022662bb6aa0ea18347443463`
- web/tests/g4-supervisor.test.mjs：`d2d0f71fe6462e9a823a97ab593b5c5a5a03c9851364a1a552fcc308af307276`

保持 G4 PARTIAL，按 Issue #46 顺序验收。仍须限定范围代码审查、当前候选五项完整 CI、Rebase 合并和准确主线 SHA 复验。未声明 G5/G6、物理资源回收、生产部署或发布验收。
