# ForgeLab

面向中高级工程师的可运行系统工程学习平台。

ForgeLab 不以视频课程为核心，而是通过可复现的代码实验、故障注入、性能指标和源码导读，训练 Go、Rust、Java 以及 Elixir/OTP 的工程设计能力。

## 当前目标

- 首条路线：Go/Rust/Java 并发与分布式系统
- 学习方式：问题驱动 + 可运行实验 + 故障复盘
- MVP：10 个实验、单用户进度、浏览器端代码运行、基础订阅
- 非目标：第一阶段不做泛数学教育、不做开放式代码执行、不做完整企业 LMS

## 文档

- [详细设计方案](docs/design.md)
- [MVP 任务清单](docs/mvp.md)

## 计划技术栈

- Web：React + TanStack Router + Nitro/H3
- API：Go
- 实验执行器：Go worker + rootless container
- 数据库：PostgreSQL
- 队列：NATS JetStream（后续可接 Kafka）
- 观测：OpenTelemetry + Prometheus
- Rust：高性能/网络实验与安全边界专题
- Java：Spring Boot、Quarkus、JVM 观测和企业系统专题
- Elixir：OTP、监督树和消息并发专题
