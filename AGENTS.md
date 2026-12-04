# AGENTS.md

本文件是在本仓库工作的 AI agent 的入口，只放每个任务都用得上的内容。其余内容按任务拆在 `docs/agents/`，用到时再读。

## 项目

ForgeOps 2.0 是一个受控的工程反馈闭环：自然反馈经 Gateway 脱敏并持久化，由 ForgeOps 自己的状态机驱动 Paseo Runtime 执行 Triage / Coding / Verification，产出 Draft PR，合并前必须通过 PR 门禁。它处于实验验证期，不能当作生产平台使用。

## 仓库地图

| 路径 | 内容 | 构建 |
|---|---|---|
| `gateway/forgeops-gateway/` | Spring Boot 4 + Java 21。状态机、Inbox/Outbox、PR 门禁、验证层；全链路的唯一事实源 | Maven |
| `runtime/forgeops-paseo-runtime/` | TypeScript 服务，只对 Gateway 暴露 `submit` / `inspect` / `cancel` | pnpm |
| `sdk/` | 2.0 浏览器接入包 `@forgeops/feedback-core`、`@forgeops/feedback-dom`，以及 `@forgeops/tracing-fastify` | pnpm |
| `examples/demo-app/` | 试点应用，`web` 和 `react-demo` 在 pnpm workspace 内 | pnpm |
| `docs/` | 实施计划、验收清单、ADR、实测证据、部署指南 | — |
| `deploy/`、`scripts/`、`registry/v2/` | 2.0 部署栈、验证脚本、项目注册样例 | — |

表里没有列出的目录（`multica/`、`policy/`、`registry/projects/`、`schemas/` 等）是 V0.1 历史材料，不是现行规则，清单见 [`docs/agents/v0.1-legacy.md`](docs/agents/v0.1-legacy.md)。

## 工具链与命令

TypeScript 工作区用 **pnpm**（10.33.0，已由 `package.json` 的 `packageManager` 锁定），不要用 npm。Gateway 用 Maven 和 JDK 21。Node 需要 22 或更高版本。

```bash
pnpm -r typecheck && pnpm -r test        # TypeScript 工作区：类型检查与测试

cd gateway/forgeops-gateway
mvn test                                 # Gateway 单元测试，不需要数据库
FORGEOPS_DB_URL=jdbc:postgresql://127.0.0.1:<端口>/forgeops_v2 \
FORGEOPS_DB_USER=<用户> FORGEOPS_DB_PASSWORD=<口令> \
mvn verify                               # 单元测试 + PostgreSQL 集成测试
```

- `*IT` 集成测试需要一个空的隔离库。`application.yml` 没有默认数据源，必须显式设置 `FORGEOPS_DB_URL`、`FORGEOPS_DB_USER`、`FORGEOPS_DB_PASSWORD`，否则 Gateway 启动失败。
- 验证脚本 `scripts/verify-v2-*.sh` 的退出码：`0` 全部通过且无跳过，`1` 有失败，`2` 缺前置条件，`3` 有 SKIPPED（不计入通过）。

脚本清单、镜像构建和排障见 [`docs/agents/build-and-test.md`](docs/agents/build-and-test.md)。

## 每个任务都要守的规则

- **先出验收清单，再开发。** 清单要精简、可验证，经 Owner 确认后再动手。范围、升级、仓库、入口这类关键决定由 Owner 定，其余细节自行假设并写明。
- **实跑验证并留证。** 完成后实际运行，按清单逐项核对并留下证据，只记录实际执行过的结论。SKIPPED 和 ENV_BLOCKED 不计入通过；单元测试、模拟回调、服务启动成功都不能替代真实闭环。
- **完成后推送到 `origin/dev`**，由 Owner 做集成测试。`main` 只接收从 `dev` 来的合并。
- **术语和版本口径以 [`CONTEXT.md`](CONTEXT.md) 为准。** "V0.1" 只指 2026-09 之前的历史材料，"V0.2" 一词已废弃。
- **方向性变更先有 ADR。** 改动 2.0 的不可变决议或代码安全轨之前，先在 `docs/adr/` 写 ADR。新需求先对照实施计划第 3 节的"明确不做"。
- **没有默认秘密，环境信息只放本地。** 秘密只来自部署环境。服务器地址与登录方式、内网域名与内部仓库路径、共享组件的端口和账号名、口令与令牌、内部项目标识，都不写进任何入库文件。这些信息只记录在仓库根目录的本地文件 `环境要求.md` 里（已被 `.gitignore` 排除）；样例和示例用占位符或仓库自带的 demo 标识。

协作流程、Git、测试和证据的细节见 [`docs/agents/conventions.md`](docs/agents/conventions.md)。

## 按任务阅读

| 任务涉及 | 先读 |
|---|---|
| 构建、测试、验证脚本、镜像 | [`docs/agents/build-and-test.md`](docs/agents/build-and-test.md) |
| Gateway、Runtime、SDK 的代码，状态机，数据库迁移 | [`docs/agents/architecture.md`](docs/agents/architecture.md) |
| 提交、分支、验收证据、协作流程 | [`docs/agents/conventions.md`](docs/agents/conventions.md) |
| 共享服务器、部署、环境变量、Paseo daemon | [`docs/agents/environment.md`](docs/agents/environment.md) |
| `policy/`、`multica/`、`registry/projects/` 等旧目录 | [`docs/agents/v0.1-legacy.md`](docs/agents/v0.1-legacy.md) |
| 部署步骤与运维 | [`docs/deployment-v2.md`](docs/deployment-v2.md) |
| 架构决策与修订记录 | [`docs/adr/README.md`](docs/adr/README.md) |
| 实施边界与阶段计划 | [`docs/forgeops-2.0-implementation-plan.md`](docs/forgeops-2.0-implementation-plan.md) |
| 验收项定义与当前结果 | [`docs/forgeops-2.0-acceptance-checklist.md`](docs/forgeops-2.0-acceptance-checklist.md) |
