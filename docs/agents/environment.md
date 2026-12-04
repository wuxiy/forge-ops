# 环境与部署口径

[← 返回 AGENTS.md](../../AGENTS.md)

本页说明开发、测试和部署时环境方面的约定。操作步骤见 [2.0 部署指南](../deployment-v2.md)。

## 59 服务器

口径由 Owner 确认（2026-12-04），对应仓库根目录 [`环境要求.md`](../../环境要求.md) 的第 1、4、5 条：

- 共享服务器是 `172.16.65.59`，`ssh root@172.16.65.59` 可以免密登录。
- 依赖组件（PostgreSQL、nginx 等）都部署在这台机器上。**复用现有组件，不再单独部署。**
- 这台机器上还有其他业务。只做任务必需的改动，不影响其他服务。
- 开发完成后由 Owner 手动引入并改造项目，做测试。

`环境要求.md` 的第 2、3 条（Multica server、本地 multica daemon）属于 V0.1 链路，已经作废，见 [v0.1-legacy.md](v0.1-legacy.md)。

### 与仓库现有文件的差异

- `deploy/docker-compose/forgeops-v2.yml` 自带一个 `postgres:16-alpine` 服务，其中 Gateway 的 `FORGEOPS_DB_URL` 写死为 `postgres:5432`。这与"复用 59 现有 PG"的口径不一致。部署到 59 时不要另起 postgres 容器，`FORGEOPS_DB_URL` 应指向 59 上现有的 PG。compose 文件本身还没有按这个口径修改。
- `docs/deployment-v2.md` 描述的是单机自包含的部署栈，同样没有体现复用 59 组件的做法。

## 本地运行 Gateway 时的数据源

`application.yml` 的默认数据源是 `jdbc:postgresql://172.16.65.59:5432/forgeops_v2`，用户和口令都是 `forgeops`。

- 本地启动 Gateway 或跑集成测试之前，显式设置 `FORGEOPS_DB_URL`、`FORGEOPS_DB_USER`、`FORGEOPS_DB_PASSWORD`。
- 集成测试要用空的隔离库，做法见 [build-and-test.md](build-and-test.md)。

## 配置与秘密

- 全部秘密由部署环境提供，没有默认秘密。缺必需项时，compose 和服务都会直接失败。
- Gateway 缺少 Runtime 地址或服务凭证时拒绝启动。
- GitHub 交付链默认关闭。启用时 `FORGEOPS_V2_GITHUB_ENABLED=true`、Webhook Secret 和最小只读权限的 API Token 缺一不可。
- `deploy/docker-compose/forgeops-v2.env`、`deploy/docker-compose/workspace/` 和 `deploy/docker-compose/registry-v2/` 下的文件已被 `.gitignore` 排除，不入库。

## Paseo daemon

- Paseo daemon（0.8.0）加 Codex CLI 是 Agent 的执行环境。daemon 只需要对 Runtime 主机可达。
- daemon、Codex CLI 或 `@getpaseo/client` 任一升级之后，必须重跑 `scripts/verify-v2-paseo-real.sh`（S-08）。
- daemon 不可达时反馈仍可提交，Agent Run 排队（`PASEO_UNAVAILABLE`），恢复后按幂等键找回既有 agent。

## 实验边界

ForgeOps 2.0 处于实验验证期：不承载生产流量，不接入生产凭证。真实试点仓库、最小权限凭证和 GitHub 接入，都要 Owner 明确指定之后才能进行。
