# ForgeLab 架构 v0.3

本文描述 ForgeLab 当前主线的浏览器运行边界、实验生命周期和静态发布关系。图中的箭头表示真实的数据或控制流。

## 术语与命名

| 术语 | 中文名称 | 职责 | 不包含的职责 |
|---|---|---|---|
| Browser SPA | 浏览器单页应用 | 展示实验、收集本地输入、显示运行证据 | 不提供服务端 API，不证明结果可信 |
| Experiment Registry | 实验注册表 | 将实验标识和固定版本映射到同源资源 | 不接受请求拼接路径、命令或环境变量 |
| Host Supervisor | 宿主监督器 | 校验请求、创建 Worker、观察 deadline、处理取消和终态 | 不直接执行 Guest 命令 |
| Dedicated Web Worker | 独立 Web Worker | 为一次运行承载 Unkernel，隔离运行消息和资源 | 不承担持久队列，不保证宿主 OS 资源立即回收 |
| Unkernel | Unkernel 执行引擎 | 在浏览器内创建 Linux ARM64 Guest，执行固定程序 | 不访问 Guest 外网，不调用宿主命令 |
| Guest | Linux Guest | 复制已校验资源，编译、链接并执行实验程序 | 不挂载主机目录，不接收宿主凭据 |
| Static Hosting | 静态托管 | 提供同源 HTML、JavaScript、Wasm、SDK 和固定实验资源 | 不运行计算 Worker，不保存实验任务 |

“Runner”在本文中指浏览器内的无状态实验执行接口。它保留 `runner/contract/v1` 的请求、事件和结果语义。它不指历史 Native Runner。

## 系统边界与数据流

```mermaid
flowchart LR
    U[研究者] --> SPA[Browser SPA<br/>实验 UI、Registry]
    HOST[Static Hosting<br/>Cloudflare Pages] --> SPA
    SPA --> SUP[Host Supervisor<br/>validate / deadline / cancel]
    SUP --> WORKER[Dedicated Web Worker<br/>每次运行一实例]
    ASSET[同源固定资源<br/>Wasm、SDK、manifest、fixture、Lab Pack] --> WORKER
    WORKER --> ENGINE[Unkernel<br/>浏览器内 Linux ARM64]
    ENGINE --> GUEST[Guest<br/>只读 9p + 临时内存文件系统]
    GUEST --> PROGRAM[固定 fixture<br/>或 Guest 内 Go compile/link]
    SPA --> IDB[(IndexedDB：源码、结果、进度)]
    SPA -. 不连接 .-> OUT[排除范围<br/>Go API、Node Runner、容器池、数据库、Wisp]
```

静态托管只提供资源。页面创建 Host Supervisor，Host Supervisor 为每次运行创建一个新的 Dedicated Web Worker。Worker 在 Unkernel 中加载内核和固定资源，再启动 Guest 程序。编辑模式的编译器、依赖档案和用户源码也在 Guest 内处理。

Guest 不配置外部网络，不挂载主机目录，不接收凭据或宿主执行回调。浏览器只校验同源资源和 SHA-256 摘要。客户端结果属于本地学习证据，不是可信服务端认证。

## 单次运行时序

```mermaid
sequenceDiagram
    actor User as 研究者
    participant SPA as Browser SPA
    participant Host as Host Supervisor
    participant Worker as Dedicated Web Worker
    participant VM as Unkernel Guest
    participant Proc as Guest 程序

    User->>SPA: 选择实验并提交运行参数
    SPA->>Host: run_id、experiment、revision、timeout_ms
    Host->>Host: 校验请求并发送 queued、running
    Host->>Worker: postMessage(request 或 {request, source})
    Worker->>VM: 加载同源 Wasm、SDK、manifest 和固定资源
    VM->>VM: 校验摘要并启动 Guest
    alt 编辑模式
        Worker-->>Host: loading_toolchain、compiling、linked
        VM->>VM: 编译并链接用户源码
    end
    VM->>Proc: 启动固定验收命令
    Proc-->>Worker: stdout / stderr
    Worker-->>Host: guest_output 和运行结果
    Host->>Worker: 结果前检查 AbortSignal 或 deadline
    Host->>Worker: 终止 Worker
    Host-->>SPA: succeeded、failed、timeout 或 cancelled
    SPA-->>User: 阶段、检查项、日志和结构化结果
```

正常终态要求 Guest 先完成 `vm.stop()`，再调用 `Worker.terminate()`。异常终态直接终止 Worker。浏览器没有 Worker join API，因此不把 Worker 消失解释为宿主 OS 资源已全部回收。后台页面节流会影响时间精度。

## 构建与静态发布

```mermaid
flowchart TD
    SRC[实验源码与 vendor 依赖] --> BUILD1[构建固定 ARM64 fixture]
    GO[Go 1.27.4 官方工具链] --> BUILD2[生成 Go Lab Pack]
    UNK[固定 Unkernel Release] --> VERIFY[核对发布包与内核 SHA-256]
    BUILD1 --> VERIFY2[生成 manifest 与 artifact digest]
    BUILD2 --> VERIFY2
    VERIFY --> PACKAGE[web/public 静态资源]
    VERIFY2 --> PACKAGE
    PACKAGE --> CHECK[真实 Chromium 正向验收<br/>逐文件摘要与大小检查]
    CHECK --> PREVIEW[Cloudflare Pages 预览]
    PREVIEW --> PRODUCTION[通过发布检查后发布正式版本]
    NEG[负向测试资源] -. 只进入 CI .-> CHECK
    NEG -. 不进入 .-> PACKAGE
```

构建脚本拒绝不匹配的 Go 版本、Unkernel 发布包或内核摘要。静态包只包含正向验收所需资源。负向 fixture 只用于 CI 控制，不进入发布目录。发布前需要完成许可证、第三方声明和 Unkernel 对应源码审核。

## 生命周期与成功条件

运行状态为 `queued → running → succeeded / failed / timeout / cancelled`。无效请求只产生一个 `failed` 事件。

只有以下条件同时满足时才返回成功：

1. 固定 artifact 摘要匹配。
2. Guest 程序退出码为 `0`。
3. 五项注册验收检查各出现一次并全部通过。
4. 合并日志未截断。
5. Guest 已完成停止。

取消和超时由 Host Supervisor 的 `AbortSignal`、单调时钟和 Worker 终止处理。超时不是 Guest 响应的结果。清理失败显式返回失败结果。

## 资源与信任边界

- 固定参考模式使用 256 MiB Guest、单 vCPU 和 64 KiB 合并日志上限。
- 编辑编译模式使用 768 MiB Guest、单 vCPU 和 120000 毫秒最大 deadline。
- 资源加载使用同源请求、大小上限和 SHA-256 校验。
- 9p 只暴露已校验的只读资源，Guest 内再复制并校验实际文件。
- 用户源码限制为一个不超过 64 KiB 的 Go 文件和固定依赖集合。
- WebAssembly 与 Worker 不自动等同于经过认证的生产多租户沙箱。

## 后续边界

P3 已完成 IndexedDB 持久化、版本绑定、导入导出、重置与存储错误提示。P4 的 F3.1–F3.3 已合并：版本清单、独立 Cache Storage、Service Worker waiting/activate、故障恢复及真实隔离浏览器验收。F3.4–F3.6 在草稿 PR #12，生产构建仍在线优先；只有受保护的 `preview/initial` Pages 构建启用离线包装。源码候选分发与运行时缓存分离。实际预览鉴权、Keystone 权限和对应源码审核仍是发布门槛。P5 再评估 Zig、Rust 和其他 Linux 实验。除非单独完成机制验证，不引入虚拟网络、多 Guest、快照或远程执行服务。

## 离线与源码分发边界（F3）

Service Worker 只交付经摘要验证的静态运行资源，不执行 Guest。它使用每个发布清单的 SHA-256 作为缓存代际标识，等待旧页面退出后切换版本，不混用资源。IndexedDB 用户数据与资源版本分开。源码候选包在构建隔离环境生成，单独分块、绑定 Runtime 摘要，不放入 web/dist，也不参加离线预缓存。预览构建已验证，真实 Access 会话与公开对应源码分发尚未通过。详见 [离线协议](offline.md) 和 [源码分发](source-distribution.md)。
