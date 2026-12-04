# 架构与不变量

[← 返回 AGENTS.md](../../AGENTS.md)

本页用于定位代码，并列出改动前必须知道的不变量。接口契约的完整定义在[实施计划](../forgeops-2.0-implementation-plan.md)第 4 至 6 节，决策依据在 [ADR 索引](../adr/README.md)。

## 分层

```text
Feedback SDK（浏览器）
        │  短期项目令牌
        ▼
ForgeOps Gateway（Spring Boot）  唯一事实源：状态机、重试、审计、门禁
        │  内部服务凭证
        ▼
forgeops-paseo-runtime（Node）   只执行一次 Run：submit / inspect / cancel
        │
        ▼
Paseo daemon + Codex             Triage / Coding：每 Run 独立 Worktree
                                 Verification / Failure Analysis：只读的隔离任务目录
```

- **Gateway 拥有工作流。** 状态迁移、attempt、重试、幂等、Gate 和审计都只在这里。其他组件写入事实或发出请求，不直接改状态。
- **Runtime 只是执行边界。** 它不含工作流决策，不持久化 Prompt、Context 或 Agent 输出，默认只绑定回环地址。
- **SDK 只做采集与提交。** 身份令牌由宿主后端签发。浏览器不能传入 Agent Provider、工作目录、权限、超时或输出 Schema。

## Gateway 代码地图

包根是 `gateway/forgeops-gateway/src/main/java/com/company/forgeops/v2/`，`GatewayApplication` 只扫描这个包。

| 包 | 职责 | 入口类 |
|---|---|---|
| `api/` | 浏览器面 API：`/api/v2/projects/{projectId}/feedback` 及其下的 `/mine`、详情、`/reopen`、`/retry` | `FeedbackV2Controller` |
| `security/` | HMAC-SHA256 短期项目令牌的校验，以及 CORS | `ProjectTokenService`、`ProjectTokenFilter`、`ProjectCorsFilter` |
| `workflow/` | 状态机。唯一允许修改 Feedback 状态和当前 Cycle 的模块 | `FeedbackWorkflow`、`FeedbackState` |
| `feedback/domain/` | Feedback、Cycle、Context Snapshot、项目内编号及其仓储 | `Feedback`、`FeedbackCycle`、`ContextSnapshot` |
| `context/` | 上下文边界：白名单采集、去除凭据与 PII、生成落库的 JSON | `ContextPreparation` |
| `registry/` | 项目注册：YAML 解析、Schema 校验、全局策略合并、路径白名单、原子刷新 | `ProjectCatalog`、`ResolvedProject` |
| `agent/domain/` | Agent Run 事实：角色、状态、attempt、幂等键 | `AgentRun`、`AgentRole`、`AgentRunState` |
| `agent/execution/` | 执行边界：调度、监控、与 Runtime 的 HTTP 适配、代码固定的输出 Schema | `AgentExecution`、`AgentRunDispatcher`、`AgentContracts` |
| `integration/` | 对账入口，以及 Inbox/Outbox 的领域事实 | `Reconciler`、`IntegrationEvent`、`OutboxEvent` |
| `integration/inbox/` | Inbox：先落库再应用，重复事件返回原事实 | `IntegrationInbox` |
| `integration/outbox/` | Outbox：与领域状态同事务写入，提交后异步投递 | `OutboxDispatcher`、`AgentRunOutboxPublisher` |
| `integration/github/` | GitHub 边界：Webhook 签名校验与归一化、PR 与 Merge 客户端 | `GitHubWebhookController`、`GitHubWebhookSignature` |
| `verification/` | 验证层编排，交付证据的登记与核验 | `VerificationService`、`DeliveryEvidenceService` |
| `verification/gate/` | 确定性 Gate，输出 PASS、WARN 或 BLOCK；通往 `GATE_PASS` 和机器 Merge 的唯一路径 | `VerificationGate` |
| `verification/graph/` | Verification Graph V1：从基线快照和文件 diff 就地计算影响集 | `VerificationGraphService` |
| `verification/executor/` | Docker 一次性执行栈：内部网络、只读 rootfs、任务目录是唯一挂载 | `DockerVerificationExecutor` |
| `verification/domain/` | 验证计划、Run、证据、节点与边 | `VerificationPlan`、`VerificationEvidence`、`DeliveryEvidence` |
| `audit/`、`observability/` | 追加写审计；`/actuator/metrics` 上的 `forgeops_*` 指标 | `AuditTrail`、`ForgeOpsMetrics` |

## 状态机

`FeedbackState` 共 21 个状态，迁移表写在枚举内部，只由 `FeedbackWorkflow` 执行。简化后的主路径：

```text
RECEIVED → CONTEXT_READY → TRIAGE_QUEUED → TRIAGE_RUNNING
                                                    ├─ NEEDS_INPUT（补充后可回到 CONTEXT_READY 或 TRIAGE_QUEUED）
                                                    ├─ NO_CODE_REQUIRED → WAITING_VERIFY
                                                    └─ CODE_QUEUED → CODE_RUNNING → PR_READY
PR_READY → VERIFY_RUNNING → GATE_PASS → BUILD_RUNNING → DEPLOY_RUNNING → WAITING_VERIFY
WAITING_VERIFY → DONE 或 REOPENED；REOPENED 开新 Cycle，回到 CONTEXT_READY
```

各阶段的 `*_FAILED` 状态不能自动恢复，只能显式重试。例如 `VERIFY_FAILED` 可以回到 `VERIFY_RUNNING` 或 `CODE_QUEUED`。完整迁移表见 [FeedbackState.java](../../gateway/forgeops-gateway/src/main/java/com/company/forgeops/v2/workflow/FeedbackState.java) 和实施计划第 5.3 节。

改动状态机时的硬性要求（实施计划第 5.3 节）：

- 非法迁移返回冲突，不静默忽略。终态不能被外部事件倒退。
- 每个 Cycle 最多一个当前 Triage Run 和一个当前 Coding Run。attempt 递增，不覆盖旧 Run。
- Reopen 创建新 Cycle。旧 Cycle、Context Snapshot 和 Agent Run 不修改，也不重新消费。
- 用户可见状态由内部状态映射生成，不单独存一份。

## 数据库

- 库名固定为 `forgeops_v2`，Flyway 从 `V1` 开始。迁移文件在 `src/main/resources/db/migration/`，命名是 `V<n>__<描述>.sql`。
- Hibernate 设为 `ddl-auto: validate`，结构变更必须写迁移。
- 迁移只前向，没有降级脚本。
- 不做 V0.1 数据迁移、双写或旧状态映射（决议 #5）。

## Runtime

`runtime/forgeops-paseo-runtime/src/`：

| 文件 | 内容 |
|---|---|
| `server.ts` | HTTP 服务：`POST /v1/runs` 提交，`GET /v1/runs/{idempotencyKey}` 查询，`POST /v1/runs/{idempotencyKey}` 取消。没有服务凭证的请求一律返回 401 |
| `service.ts` | Run 生命周期：幂等、超时、排队、离线恢复 |
| `store.ts` | Run 状态持久化，只存标识符 |
| `paseo-adapter.ts` | 对 `@getpaseo/client` 的封装，唯一的生产适配器 |
| `config.ts` | 环境变量的读取与校验 |

必填环境变量是 `FORGEOPS_RUNTIME_SERVICE_TOKEN`、`FORGEOPS_RUNTIME_DATA_FILE`、`FORGEOPS_RUNTIME_ALLOWED_ROOTS`。默认端口 7676，默认只绑 `127.0.0.1`。绑定 `0.0.0.0` 必须同时声明 `FORGEOPS_RUNTIME_PRIVATE_NETWORK=true`。

## SDK

- `@forgeops/feedback-core`：`FeedbackCore`、`RequestContextCollector`、`ForgeOpsGatewayClient`，与框架无关。
- `@forgeops/feedback-dom`：唯一的 UI 实现，入口是 `initForgeOpsFeedback()`。重复初始化返回已有句柄。
- `@forgeops/tracing-fastify`：Fastify 5 的 Request-ID 链路插件。

2.0 只支持 core 和 dom 两个浏览器包。接入方式见 [`sdk/forgeops-feedback-core/README.md`](../../sdk/forgeops-feedback-core/README.md)。

## 改动前必须知道的不变量

每一条都有对应的 ADR 或实施计划决议，改动之前先读原文。

| 不变量 | 出处 |
|---|---|
| Paseo 是唯一启用的 Agent Provider。不做 Provider 注册中心、自动路由或静默故障切换。切换必须新开 attempt，并走 ADR。 | [ADR-0013](../adr/0013-single-paseo-execution-multica-deferred.md) |
| Agent 自动化的终点是 Draft PR。合并前必经 `PR_READY → VERIFY_RUNNING → GATE_PASS`。 | [ADR-0002](../adr/0002-pr-gate-before-merge.md) |
| 机器 Merge 需要四个条件同时成立：`autoMerge` 开启、Gate 决策为 PASS、必需证据全部 PASS 且绑定当前 head SHA、目标是非生产环境。生产部署与最终验收必须人工。 | [ADR-0005](../adr/0005-deterministic-auto-merge.md) |
| Gate 是确定性的，LLM 的任何输出都不能成为放行输入。五条代码安全轨不可配置，registry 的项目层只能收紧。 | [ADR-0006](../adr/0006-gate-policy-registry-and-safety-rails.md) |
| 不可信的 PR 代码永不在 Gateway 主机上执行。单元、API、契约测试在项目 CI，E2E 与性能测试在隔离执行器。 | [ADR-0004](../adr/0004-hybrid-test-execution.md) |
| E2E 指向一次性验证栈，失败即失败。`testEnvironment` 不承载 PR 阶段的验证。 | [ADR-0008](../adr/0008-e2e-ephemeral-verification-stack.md) |
| 验证侧 LLM 只接受脱敏后的文本摘要和截图，模型端点必须在可信域内。trace、原始 payload 和原始日志不进 LLM。 | [ADR-0010](../adr/0010-evidence-llm-boundary-storage-retention.md) |
| LLM 产生的边只能扩大影响集或提升风险，不能反向。图谱缺失或过期时保守回退。 | [ADR-0007](../adr/0007-verification-graph-v1.md) |
| Agent 输出必须满足代码里固定的 JSON Schema，不符合即 `INVALID_OUTPUT`，不得靠字符串匹配推进状态。Agent 报告的 PR、Commit 和测试结果只是声明，必须由 DeliveryEvidence 独立查询核验。 | 实施计划第 6.2 节 |
| 外部事件必须带 `externalEventId`，缺失直接拒绝。乱序事件进入 `DEFERRED`，不标成已处理。 | 实施计划第 6.3 节 |
| 测试从模块的公开接口进入，不绕过接口去验证内部类。 | 实施计划第 4.1 节 |
