# 构建与测试

[← 返回 AGENTS.md](../../AGENTS.md)

本页说明怎么在本机跑类型检查、单元测试、集成测试和验证脚本。命令本身的出处是 [README](../../README.md) 的"本地质量检查与验证脚本"和[实施计划](../forgeops-2.0-implementation-plan.md)第 8 节。

## 工具链

| 组件 | 版本 | 说明 |
|---|---|---|
| JDK | 21 | Gateway 与 `examples/demo-app/api` |
| Maven | 3.6+ | 仓库没有 Maven wrapper，用本机 `mvn` |
| Node | 22+ | Runtime 镜像基于 `node:22-alpine` |
| pnpm | 10.33.0 | 由根目录 `package.json` 的 `packageManager` 锁定 |
| Docker | Engine + Compose v2 | 集成测试和全部验证脚本都需要 |

## TypeScript 工作区

workspace 成员定义在 `pnpm-workspace.yaml`：`sdk/forgeops-feedback-core`、`sdk/forgeops-feedback-dom`、`sdk/forgeops-tracing-fastify`、`runtime/forgeops-paseo-runtime`、`examples/demo-app/web`、`examples/demo-app/react-demo`。

```bash
pnpm install --frozen-lockfile
pnpm -r typecheck                          # 全部成员的 tsc / vue-tsc --noEmit
pnpm -r test                               # 有 test 脚本的成员
pnpm --filter @forgeops/paseo-runtime test # 单个包
```

- `test` 脚本只存在于 `runtime/forgeops-paseo-runtime` 和 `sdk/forgeops-feedback-core`，都是先 build 再 `node --test`。`feedback-dom`、`tracing-fastify` 和两个 demo 只有 typecheck，所以 `pnpm -r test` 通过不代表这些包有断言（对应验收项 Q-04，当前 ENV_BLOCKED）。
- pnpm 10 默认不执行依赖的构建脚本。白名单在 `pnpm-workspace.yaml` 的 `onlyBuiltDependencies`，目前只有 esbuild。

## Gateway

在 `gateway/forgeops-gateway/` 下执行。

| 命令 | 覆盖范围 | 前置条件 |
|---|---|---|
| `mvn test` | surefire 单元测试（`*Test`） | 无 |
| `mvn verify` | 单元测试 + failsafe 集成测试（`*IT`） | 空的隔离 PostgreSQL 库；本机 Docker |

### 集成测试的数据库

`*PostgresIT` 通过 Spring 的默认数据源连库，连接信息来自三个环境变量：

```bash
FORGEOPS_DB_URL=jdbc:postgresql://127.0.0.1:<端口>/forgeops_v2
FORGEOPS_DB_USER=<用户>
FORGEOPS_DB_PASSWORD=<口令>
```

- 每次运行都要用空的、隔离的 `forgeops_v2`。Flyway 会从零执行迁移，测试写入数据后不清理。复用非空库会失败：实测复用后 `VerificationLayerPostgresIT` 撞上唯一约束 `uq_verification_plan_open`。
- `application.yml` 没有默认数据源。不设这三个变量时 Gateway 启动失败，日志是 `Failed to configure a DataSource`。
- 需要连共享库时，连接信息取自本地文件 `环境要求.md`（不入库）。不要为了让测试跑起来，把共享库的地址或口令写进任何入库文件。
- 没有可用数据库时构建失败，不会跳过（Q-02）。
- `DockerVerificationExecutorIT` 需要本机 Docker，会预先拉取 `alpine:3.20`，并真实创建、销毁一次性验证栈。

验证脚本的做法可以照搬：用 Docker 起一个临时的 `postgres:16-alpine`，导出三个变量，跑完后删掉容器。

### 一键脚本

`scripts/verify-v2-e2e.sh` 会自动完成上面的全部步骤：起临时数据库、`mvn verify`、pnpm、compose 校验，以及在真实 Gateway 和 Runtime 进程上的 API 断言。

## 验证脚本

| 脚本 | 验证内容 | 外部依赖 |
|---|---|---|
| `scripts/verify-v2-e2e.sh` | 完整闭环：`mvn verify` + pnpm + compose 校验 + 真实进程上的 API 与边界断言 | Docker、JDK 21 |
| `scripts/verify-v2-recovery.sh` | 故障注入：Gateway `kill -9`、PostgreSQL 中断、Runtime 重启 | Docker、JDK 21 |
| `scripts/verify-v2-security.sh` | 无默认秘密、Webhook 签名与重放、日志无秘密、私网暴露 | Docker、JDK 21 |
| `scripts/verify-v2-paseo-real.sh` | 真实 daemon 通道：同 key 并发幂等、取消、断连恢复 | 运行中的 Paseo daemon（0.8.0 及以上） |

退出码：

| 退出码 | 含义 |
|---|---|
| `0` | 执行的断言全部通过，且没有 SKIPPED |
| `1` | 至少一项 FAIL |
| `2` | 前置条件缺失。三个脚本都检查 JDK 21，`verify-v2-e2e.sh` 还检查 Docker |
| `3` | 存在 SKIPPED，例如没有 Paseo daemon。不计入通过 |

注意事项：

- 脚本占用固定的本地端口（Gateway 18095–18097、Runtime 17678–17682、数据库 55433–55435）和固定的容器名，不要并行跑。数据库端口可以用 `FORGEOPS_VERIFY_DB_PORT` 覆盖。
- 失败时的日志保存在 `/tmp/verify-v2-logs-<脚本名>/`。
- daemon、Codex CLI 或 `@getpaseo/client` 任一升级之后，必须重跑 `scripts/verify-v2-paseo-real.sh`（S-08）。
- 退出码 `0` 只代表脚本明确执行的断言通过。汇报时把 SKIPPED 项如实标出。

## 镜像构建

构建上下文是仓库根目录：

```bash
docker build -t forgeops-gateway:v2 -f gateway/forgeops-gateway/Dockerfile .
docker build -t forgeops-runtime:v2  -f runtime/forgeops-paseo-runtime/Dockerfile .
```

## Compose 静态校验

`deploy/docker-compose/forgeops-v2.yml` 里的必需变量写成 `${VAR:?…}`，缺任何一个，`config` 都会失败。先准备一个只含临时值的 env 文件再校验：

```bash
docker compose -f deploy/docker-compose/forgeops-v2.yml --env-file <env 文件> config -q
```

最少需要这五个变量：`FORGEOPS_DB_USER`、`FORGEOPS_DB_PASSWORD`、`FORGEOPS_DB_NAME`、`FORGEOPS_V2_SECURITY_TOKEN_SECRET`、`FORGEOPS_RUNTIME_SERVICE_TOKEN`。`verify-v2-e2e.sh` 第 3 步就是这么做的。

## 排障

- shell 里设了 `http_proxy` 时，`curl` 访问 `127.0.0.1` 会被代理拦截，返回空内容或 `000`。加上 `--noproxy '*'`。
