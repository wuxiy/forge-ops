<div align="center">

# ForgeOps 2.0

**把自然反馈变成受控 Agent 执行与可复核交付的工程闭环**

<img src="assets/banner.webp" alt="ForgeOps 2.0 — 把自然反馈变成受控 Agent 执行与可复核交付的工程闭环" width="100%">

[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg)](./LICENSE)
![Status: experimental](https://img.shields.io/badge/status-experimental-orange.svg)

</div>

> [!IMPORTANT]
> ForgeOps 2.0 处于实验验证期：可以部署成单机私有网络上的实验平台，但真实试点和自然反馈的价值样本还没有完成，不能作为发布级平台，也不能用于生产自动化。

---

## 这是什么

ForgeOps 2.0 是一个受控的工程反馈闭环：反馈经 Gateway 脱敏和持久化后，由 ForgeOps 自己的状态机驱动 Paseo Runtime 执行 Triage / Coding / Verification。Coding Agent 的终点是待验证的 Draft PR；合并前必须通过 PR 门禁，确定性 Gate 在满足 ADR-0005 全部条件时可以机器 Merge，生产部署与最终验收仍然必须人工。

它由三部分组成：

- **Gateway**（Java，Spring Boot 4）：状态机、重试和审计的唯一事实源。
- **Paseo Runtime**（TypeScript）：Agent 执行边界，只提供 `submit`、`inspect`、`cancel`。
- **Feedback SDK**（TypeScript）：浏览器端的采集、提交与反馈面板。

## 为什么需要它

把一条自然反馈变成一次可信的修复，卡点通常不在写代码，而在链路上的不确定性：上下文要人工整理，Agent 的行为边界不可控，AI 的自我结论不能直接采信，交付与验证证据散落各处、无法回溯。

ForgeOps 2.0 把这段链路收进一个有状态机、有确定性门禁、有全链审计的实验平台：可重试、可审计，且默认不信任任何未经独立核验的声明。

## 你会得到什么

<img src="assets/features.webp" alt="受控 Agent 执行、确定性 PR 门禁、可回溯验证证据" width="100%">

- **受控 Agent 执行**：Triage 和 Coding 的每次 Run 使用独立的 Worktree，Verification 与 Failure Analysis 只读取隔离的任务目录。浏览器不能传入 Provider、工作目录、权限或超时。
- **确定性 PR 门禁**：Gate 是确定性规则引擎，输出 PASS、WARN 或 BLOCK，LLM 的输出不参与放行。只有 [ADR-0005](docs/adr/0005-deterministic-auto-merge.md) 的四个条件全部成立，才能以机器身份 Merge。
- **可回溯的验证证据**：Agent 报告的 PR、Commit 和测试结果只是声明，由独立查询核验。证据与审计锚定同一个 Cycle，大件过期清理后，摘要和审计记录仍然保留。

## 边界与运行方式

```text
Feedback SDK / Host identity
          │
          ▼
ForgeOps Gateway ──service credential──► forgeops-paseo-runtime ──► Paseo daemon
      │                                             ├─ Triage / Coding：每 Run 独立 Worktree 与分支
      │                                             └─ Verification / Failure Analysis：只读任务目录（ADR-0013）
      ├──受控调度──► 隔离执行器 / 一次性验证栈（ADR-0004/0008，Docker 隔离：内部网络、只读 rootfs、镜像白名单）
      ├─ PostgreSQL: Feedback / Cycle / Context / Run / Inbox / Outbox / Verification(plan/run/evidence/node/edge)
      └─ Git/CI/Deploy evidence（GitHub Webhook 边界已实现；真实试点接入待 Owner 指定）
```

- Gateway 是状态机、重试和审计的唯一事实源；2.0 默认只通过 Paseo 执行 Triage、Coding、Verification 和 Failure Analysis；隔离执行器只负责运行受控测试，不是状态源。
- Runtime 只提供内部的 `submit`、`inspect`、`cancel`，默认只绑定 loopback。
- 浏览器不能传入 Agent Provider、工作目录、权限、超时或输出 Schema。
- Triage/Coding 输出必须满足代码固定的 JSON Schema；Coding 声称的 PR/Commit 不能直接推进为 `PR_READY`。
- 合并前必经 PR 门禁（`PR_READY → VERIFY_RUNNING → GATE_PASS`，ADR-0002/0005）；确定性 Gate 满足 ADR-0005 全部条件时可机器 Merge。
- Multica 保留为独立的人机工作管理面，不进入 2.0 P0 主链；如后续证明存在 Paseo 无法满足的硬需求，只能按 ADR-0013 的准入门槛以影子/可选 Adapter 重新评审。

## 仓库鸟瞰

| 路径 | 内容 | 构建 |
|---|---|---|
| `gateway/forgeops-gateway/` | Spring Boot 4 + Java 21。状态机、Inbox/Outbox、PR 门禁、验证层，全链路的唯一事实源 | Maven |
| `runtime/forgeops-paseo-runtime/` | TypeScript 服务，只对 Gateway 暴露 `submit` / `inspect` / `cancel` | pnpm |
| `sdk/` | 浏览器接入包 `@forgeops/feedback-core`、`@forgeops/feedback-dom`，以及 Fastify 5 的 Request-ID 链路插件 `@forgeops/tracing-fastify` | pnpm |
| `examples/demo-app/` | 试点应用，`web` 和 `react-demo` 在 pnpm workspace 内 | pnpm |
| `deploy/`、`scripts/`、`registry/v2/` | 2.0 部署栈、验证脚本、项目注册样例 | — |
| `docs/` | 实施计划、验收清单、ADR、实测证据、部署指南 | — |

`multica/`、`policy/`、`schemas/` 等其余目录属于 V0.1 历史材料，不是 2.0 的部署或接口说明，清单见 [`docs/agents/v0.1-legacy.md`](docs/agents/v0.1-legacy.md)。

## 快速开始

用 Docker Compose 起一套单机栈：PostgreSQL、Gateway、Runtime 三个容器。

前置条件只有 Docker 和 Compose v2。JDK 21 与 Node 22 在镜像的多阶段构建里，构建机不用另外安装。Agent 的执行还需要一个 Paseo daemon，安装步骤见部署指南第 5 节。

```bash
# 1) 构建镜像（在仓库根目录执行）
docker build -t forgeops-gateway:v2 -f gateway/forgeops-gateway/Dockerfile .
docker build -t forgeops-runtime:v2  -f runtime/forgeops-paseo-runtime/Dockerfile .

# 2) 准备部署参数与试点注册（全部秘密由部署环境提供，缺失即显式失败）
cd deploy/docker-compose
cp forgeops-v2.env.example forgeops-v2.env
mkdir -p registry-v2 workspace/demo-app
cp ../../registry/v2/projects/demo-app.yaml.example registry-v2/demo-app.yaml

# 3) 启动并做健康检查
docker compose -f forgeops-v2.yml --env-file forgeops-v2.env up -d
curl -s http://127.0.0.1:18093/actuator/health    # 期望 {"status":"UP"}
```

第 2 步复制出来的两个文件需要处理：

- `forgeops-v2.env`：填写数据库账号和口令、两个服务秘密、Paseo daemon 地址。必需项缺失时 compose 会直接拒绝启动，没有任何默认秘密。
- `registry-v2/demo-app.yaml`：把试点仓库克隆到 `workspace/demo-app`。启用 GitHub 交付链时，按真实仓库填写 `github.*` 字段。

> [!NOTE]
> 没有 Paseo daemon 时这套栈也能启动：反馈照常提交，Agent Run 排队（`PASEO_UNAVAILABLE`）。daemon 恢复后按幂等 key 找回既有 agent，不会重复创建。

完整落地步骤（env、registry、workspace 说明，健康验证，运维与回滚）见 [2.0 部署指南](docs/deployment-v2.md)。

## 配置

Gateway 和 Runtime 的必填项都由部署环境提供，没有默认值，缺失时启动失败。可选项的默认值见下表。

**Gateway 必填**

| 变量 | 说明 |
|---|---|
| `FORGEOPS_DB_URL` | 独立 PostgreSQL 的 JDBC 连接串 |
| `FORGEOPS_DB_USER`、`FORGEOPS_DB_PASSWORD` | 数据库账号与口令 |
| `FORGEOPS_V2_REGISTRY_PATH` | 项目注册目录 |
| `FORGEOPS_V2_REGISTRY_WORKSPACE_ROOT` | 试点仓库的工作区根目录 |
| `FORGEOPS_V2_SECURITY_TOKEN_SECRET` | 浏览器短期身份令牌的 HMAC 签名秘密 |
| `FORGEOPS_RUNTIME_URL` | Runtime 地址 |
| `FORGEOPS_RUNTIME_SERVICE_TOKEN` | Gateway 调用 Runtime 的服务凭证 |

**Gateway 可选**

| 变量 | 说明 | 默认值 |
|---|---|---|
| `FORGEOPS_V2_GITHUB_ENABLED` | 启用 GitHub 交付证据链 | `false` |
| `FORGEOPS_V2_GITHUB_WEBHOOK_SECRET` | GitHub Webhook 的签名秘密，启用 GitHub 时必填 | 空 |
| `FORGEOPS_V2_GITHUB_API_TOKEN` | 最小只读权限的 GitHub API Token，启用 GitHub 时必填 | 空 |
| `FORGEOPS_V2_GITHUB_MACHINE_MERGE_TOKEN` | 机器身份 Merge 专用的 Token，与人工 Token 分离；未配置时 autoMerge 不可用 | 空 |
| `FORGEOPS_V2_PLANNER_ENABLED` | 验证计划 Planner，不可用时确定性回退 | `true` |
| `FORGEOPS_V2_EXECUTOR_ENABLED` | 隔离执行器 | `false` |

**Runtime**

| 变量 | 说明 | 默认值 |
|---|---|---|
| `FORGEOPS_RUNTIME_SERVICE_TOKEN` | 服务凭证，必填 | — |
| `FORGEOPS_RUNTIME_DATA_FILE` | Run 状态的持久化文件，必填 | — |
| `FORGEOPS_RUNTIME_ALLOWED_ROOTS` | 允许访问的项目根目录，必填 | — |
| `FORGEOPS_PASEO_URL` | Paseo daemon 地址 | `ws://127.0.0.1:6767/ws` |
| `FORGEOPS_PASEO_PROVIDER` | Paseo 使用的 Provider | `codex/gpt-5.5` |
| `FORGEOPS_PASEO_PASSWORD` | daemon 口令 | 空 |
| `FORGEOPS_RUNTIME_RUN_TIMEOUT_MS` | 单次 Run 的超时 | `900000`（15 分钟） |
| `FORGEOPS_RUNTIME_MAX_CONCURRENT_PER_PROJECT` | 每个项目的并发 Run 上限 | `1` |

Runtime 默认只绑定 `127.0.0.1:7676`，不持久化 Prompt、Context 或 Agent 输出。

启用 GitHub 交付链时，每个 v2 项目要在注册文件里声明准确的 `github.repository`、`github.baseBranch`、`github.allowedMergeLogins`、唯一的 `github.requiredCheckName`，以及非生产的 `github.testEnvironment`。Webhook 入口是 `POST /integrations/github`，只接受 `X-Hub-Signature-256` 校验通过的字节；Agent 报告的 PR 还会经 GitHub REST 查询独立比对。

真实 Git、CI、测试部署的接入，最小权限凭证和两个试点仓库，都要 Owner 明确指定后才能进行，详见验收清单的 `S-06`、`DEL-*`、`OPS-*` 与 `VAL-*`。

## 接入 SDK

2.0 只支持两个浏览器包：`@forgeops/feedback-core` 负责与框架无关的采集和提交，`@forgeops/feedback-dom` 是唯一的 UI 实现。两个包目前只在本仓库的 pnpm workspace 里使用，没有发布到 npm。真实示例见 `examples/demo-app/web/src/main.ts` 和 `examples/demo-app/react-demo/src/main.tsx`。

```ts
import { initForgeOpsFeedback } from '@forgeops/feedback-dom'

initForgeOpsFeedback({
  gatewayUrl: 'http://localhost:8080',
  projectId: 'demo-app',
  async getToken() {
    // 令牌由宿主后端签发：绑定已登录用户、一个项目 ID 和短有效期
    const response = await fetch('/api/forgeops/token')
    if (!response.ok) throw new Error('Host did not issue a ForgeOps token')
    return response.text()
  },
})
```

SDK 不提供匿名或写死令牌的回退，令牌也不会出现在浏览器源码、本地存储或构建变量里。令牌的格式和宿主后端要满足的条件见 [`sdk/forgeops-feedback-core/README.md`](sdk/forgeops-feedback-core/README.md)。

## 本地质量检查与验证脚本

本地构建和测试需要 JDK 21、Maven 3.6+、Node 22+ 和 pnpm 10.33（版本由根目录 `package.json` 的 `packageManager` 锁定）。

```bash
# TypeScript 工作区（runtime + sdk + 示例）
pnpm install --frozen-lockfile
pnpm -r typecheck && pnpm -r test

# Gateway 单元测试，不需要数据库
cd gateway/forgeops-gateway
mvn test

# Gateway 全量：单元（surefire）+ PostgreSQL 集成（failsafe）
FORGEOPS_DB_URL=jdbc:postgresql://127.0.0.1:15432/forgeops_v2_probe \
FORGEOPS_DB_USER=forgeops_probe \
FORGEOPS_DB_PASSWORD=change-me \
mvn verify
```

> [!WARNING]
> `FORGEOPS_DB_*` 没有默认值，不设置时 Gateway 启动失败。`*PostgresIT` 每次运行都要指向一个空的、隔离的数据库：没有数据库时构建失败而不是跳过，复用非空库也会失败。`DockerVerificationExecutorIT` 需要本机 Docker，会真实创建并销毁一次性验证栈。

四个统一的验证入口：

| 脚本 | 验证内容 |
|---|---|
| `scripts/verify-v2-e2e.sh` | 完整闭环：`mvn verify` + pnpm + compose 校验 + 真实 Gateway、Runtime 进程上的 API 旅程 |
| `scripts/verify-v2-recovery.sh` | 故障注入：PostgreSQL 中断、Gateway `kill -9`、Runtime 重启 |
| `scripts/verify-v2-security.sh` | 安全：无默认秘密、Webhook 签名与重放、日志无秘密、私网暴露 |
| `scripts/verify-v2-paseo-real.sh` | 真实 daemon 通道：同 key 并发幂等、取消、断连恢复 |

退出码：`0` 表示执行的断言全部通过且没有跳过；`1` 表示有失败；`2` 表示缺前置条件；`3` 表示有 SKIPPED（例如没有 Paseo daemon），不计入通过。

## 当前验证状态

当前验收进度：106 PASS / 29 ENV_BLOCKED / 4 MANUAL_PENDING（逐项状态见[验收清单](docs/forgeops-2.0-acceptance-checklist.md)，执行记录见[实测证据](docs/evidence/v2.0/README.md)）。

- 已实际验证（隔离 PostgreSQL + 真实 Docker + 真实进程）：新数据库模型与迁移（V1–V5）、Inbox/Outbox、项目/身份隔离、Paseo Runtime 契约（submit/inspect/cancel、幂等、超时、排队、daemon 离线排队恢复）、每 Coding Run 独立 Worktree、验证层核心（VER-01/02/03/04/05/06/07/08/10/11/12/13/16/17/18/19/20/21/22/23/24/25/27/28：门禁状态机、确定性 Gate、图谱影响集与保守回退、一次性 Docker 验证栈、种子确定性、召回断路器、Planner 确定性回退、证据保留清理；VER-05/06 已在真实 Paseo daemon 通道复验）。
- 未签收（需要真实外部系统或 Owner 决策）：真实 GitHub PR/CI/部署链（DEL-01～09 真实部分、VER-09/14/15/26 真实通道）、真实 Paseo daemon 上以全部四种角色跑通完整闭环、两个真实试点与 20–30 条自然反馈（VAL-*）、Go/Pivot/Stop 决议。

## 文档

- [2.0 部署指南](docs/deployment-v2.md) — 镜像构建、环境变量、daemon、验证矩阵、运维、回滚与安全清单
- [2.0 实施计划](docs/forgeops-2.0-implementation-plan.md)
- [2.0 验收清单](docs/forgeops-2.0-acceptance-checklist.md)
- [架构决策记录（ADR）](docs/adr/README.md) — 验证层并入后的决议修订与设计定稿
- [现有实测证据](docs/evidence/v2.0/README.md)
- [SDK 接入说明](sdk/forgeops-feedback-core/README.md) — 令牌格式与宿主后端的签发要求
- [AGENTS.md](AGENTS.md) — 在本仓库工作的人或 AI agent 的入口，下分构建与测试、架构、约定、环境、V0.1 清单五篇（`docs/agents/`）

V0.1 架构、验收与接入说明仅作历史材料，不是 2.0 的部署或接口说明：

- [V0.1 架构](legacy/forgeops-architecture-v0.1.md) · [V0.1 验收记录](legacy/ACCEPTANCE.md) · [V0.1 接入说明](legacy/integration-guide.md)

## 许可证

[GPL-3.0](./LICENSE)

## 关于作者

[@wuxiy](https://github.com/wuxiy)
