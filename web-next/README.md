# F2-A 本机复跑

## 范围

本目录是受限候选。预览地址固定为 `http://127.0.0.1:4188`，不接入生产。候选从现有 `web/src/runtime/product.mjs` 读取五个实际注册身份，复用现有 Supervisor 和 Runner。只有注册信息允许的文件可以编辑，固定模块只读。

工作区提供 Run 和 Stop。Stop 请求取消后，页面等待 Runner 的真实终态，并显示实际输出和检查结果。选择 Save draft 可将授权文件保存到当前浏览器，刷新后恢复。重置需确认，只有再次保存才会替换已保存的草稿。未保存的编辑和最近一次运行结果只保留在当前标签页内。持久化历史与完整离线功能尚未完成。

## 准备环境

本机复跑使用 Node.js `24.22.3`、pnpm `12.24.0`、Python `3.14.11`、Python Playwright `1.65.2` 和 Chromium `159.0.8154.6`。浏览器测试需要 Chromium 可执行文件的绝对路径。

构建需要一个经过核验的原产品静态目录。可按[仓库原构建流程](../README.md)独立生成 `web/dist`，或使用已核验的参考归档。`FORGELAB_REFERENCE_DIST` 必须是该目录的绝对路径。已有本机参考目录为 `web-next/.cache/reference-18155579624`，该目录不纳入 Git。若本机没有此目录，先准备参考目录，再执行构建。

从仓库根目录进入候选目录。以下示例使用已有本机参考目录。

```sh
cd web-next
export FORGELAB_REFERENCE_DIST="$PWD/.cache/reference-18155579624"
pnpm install --frozen-lockfile
pnpm test
pnpm typecheck
pnpm build
```

如使用独立构建的 `web/dist`，在 `web-next` 目录中设置：

```sh
export FORGELAB_REFERENCE_DIST="$(cd ../web/dist && pwd)"
```

## 预览和浏览器测试

启动本机预览。

```sh
pnpm preview
```

浏览器测试直接启动后台无头 Chromium，并在临时本机端口读取 `dist`。在另一个终端进入 `web-next`，将下面的路径替换为本机 Chromium 可执行文件的绝对路径。

可在本机创建独立 Python 环境并安装指定版本的 Playwright。

```sh
python3 -m venv .cache/browser-venv
source .cache/browser-venv/bin/activate
python3 -m pip install playwright==1.65.2
```

```sh
python3 -B tests/browser.py --chromium /absolute/path/to/chromium
```

可用 `--suite layout` 或 `--suite runs` 单独运行布局或运行测试。默认运行两组。测试证据写入本机 `evidence/`，该目录不纳入 Git。

### F2-B 草稿存储层独立验证

在原版 web 依赖及其锁定的 Playwright Chromium 安装完成后，在 web-next 使用 Node.js 24 执行 `node tests/browser-drafts.mjs`。使用临时浏览器上下文及拦截的测试域名，不读取用户浏览器配置。测试复用编译清单和原工作区请求校验，验证独立 IndexedDB 的刷新恢复、只读实验拒写、旧版本冲突和写请求成功后事务中止再重试。旧版待保存键保留。此脚本只覆盖存储层。上面的浏览器测试另行验证编辑器：切换实验、取消重置、模拟写入失败、保留编辑、重试、刷新恢复和确认重置后再次保存。布局与运行测试使用独立浏览器上下文，避免草稿遮蔽初始文件读取失败。

### F2-C 旧工作区只读验证

沿用上面的 Node.js 与 Playwright 环境，在 web-next 执行 `node tests/browser-history.mjs`。脚本使用隔离的合成记录，验证旧库不存在时不会留下新库、旧记录只能展示、异常历史与损坏的待保存记录分开保留、较新数据库版本不会降级，以及读取结束后连接释放和原记录不变。原产品数据库版本为 1，内部工作区记录版本为 2。读取器尚未接入界面；此测试不证明新运行历史已持久化或支持迁移。

### F2-C 唯一终态存储验证

同一脚本还验证候选库 `forgelab-web-next-runs`。序列化后的单条记录（包括摘要、事件及 JSON 转义）按 UTF-8 计量，读写上限均为 1 MiB。超限时不写入、不截断，保留当前结果，不删除旧记录。以 run_id 为键，在单个读写事务内检查与插入。相同摘要和终态事件的 JSON 序列化结果一致才算重复；不同内容拒绝覆盖。仅保存来自运行适配器的事件，不保存编辑器输入或整个工作区。并发提交同一合成取消终态时只有一条写入，刷新后仍保留原结果。Run history 仅读取当前所选实验版本的本机摘要，按键分页。空页也可以有下一页。构建后运行 `node tests/browser-run-list.mjs` 验证界面。同一浏览器存储区的所有实验合计最多新增至 100 条。已存在的旧记录也占名额。满额时拒绝新编号，不删除原记录；同编号仍按原规则检查。浏览器实际配额可能先耗尽。尚未实现清理、迁移或导入导出；不能把旧库记录当成新的运行结果。

运行结束后，可在 Run evidence 区域点击 Save run evidence。仅保存当前实验最后一次具有有效终态的运行，不自动保存。运行输出可能包含输入片段或敏感信息，保存前请检查。浏览器拒绝写入时，结果仍可查看和重试。再次保存同一条记录不会增加条数。浏览器测试核对实际取消和成功事件，模拟一次存储拒绝并比较恢复后的本地记录。此功能不向服务器上传记录。

### 运行工作区与完整示例

项目树只显示实验模块的原始相对路径。构建时验证实验清单与制品，去掉制品路径的 src/ 前缀，不把测试生成文件列为源码。并发实验按固定来源记录校验原目录，包括 starter、solution 和 vendor。教学副本仅将这两个目录中的 main.go 和 main_test.go 分别改名为 task_cancellation.go 和 task_cancellation_test.go，内容仍按历史摘要核验。运行器的输入路径和历史原件不变。多包实验另外保留 report/testdata/expected.txt。

项目文件只读。并发实验用 Edit task cancellation 返回运行器允许修改的工作副本，查看源码不替换草稿。Command + Enter 或 Control + Enter 运行当前工作副本，不执行只读文件。其他实验保持只读。

使用上面的浏览器命令加 `--suite sources`，在手机和桌面宽度核对各级目录、文件名、内容摘要和草稿保留。

## Keylo 登录

构建时设置 `VITE_KEYLO_ISSUER`（不带尾斜杠的 HTTPS 站点）与 `VITE_KEYLO_CLIENT_ID`（已注册的公开客户端标识）。
生产回调精确为 `https://lab.likanug.top/`。使用授权码、PKCE S256 和 openid 范围，不使用客户端密钥。
登录前允许访问公开实验；未配置时显示访客状态。入口为 Account → Sign in with Keylo。
纯静态构建仅保留内存登录状态，刷新后重新授权。正式站使用 `VITE_KEYLO_SESSION=pages`，由同源 Pages Function 负责授权码交换、验签和会话恢复。退出只清除当前浏览器的 ForgeLab 会话，不结束其他 Keylo 应用的会话。

部署前为正式环境单独设置 `FORGELAB_SESSION_KEY` 加密绑定（32 个随机字节的 Base64URL 编码，不加 VITE 前缀）。运行 `node scripts/build-login.mjs`，将 `.cache/login/` 的两个文件作为 Pages 专用函数和路由配置上传，不加入静态资源清单。仅 `/auth/*` 进入函数。不得把密钥写入文件、浏览器或日志。

登录请求有效期为 10 分钟。会话 Cookie 仅保存加密的主体标识与校验字段，按 ID Token 的到期时间失效，不自动续期。退出后同步通知同源标签页。服务不可用时仍允许访客运行公开实验。该无状态方案不提供服务端单会话撤销；轮换密钥将使全部会话失效。

隔离测试：构建时设置 `VITE_KEYLO_ISSUER=https://id.invalid` 和 `VITE_KEYLO_CLIENT_ID=synthetic-lab`。静态模式运行 `node tests/browser-keylo.mjs`；开启 pages 模式重新构建后运行 `node tests/browser-pages.mjs`。
登录不授予付费、管理或其他受限能力。不要将个人凭据写入构建环境或验收日志。

运行 `pnpm test` 和 `node tests/browser-account.mjs` 验证隔离身份、签名、回调和界面状态。
合成验证不代替生产客户端登记、真实登录、退出和受限能力验证。
