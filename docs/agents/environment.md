# 环境与部署口径

[← 返回 AGENTS.md](../../AGENTS.md)

本页说明开发、测试和部署时环境方面的约定。操作步骤见 [2.0 部署指南](../deployment-v2.md)。

## 环境信息只放在本地

服务器地址、登录方式、共享库的连接信息属于环境隐私，只能记录在仓库根目录的本地文件 `环境要求.md` 里。这个文件被 `.gitignore` 排除，不入库。

- 不要把地址、登录方式、口令、内网域名、内部仓库路径、共享组件的端口和账号名、内部项目标识写进任何入库文件，包括文档、配置样例、脚本默认值、测试夹具和验收证据。样例和示例里用占位符或仓库自带的 demo 标识。
- 新克隆里没有 `环境要求.md`。需要连接共享环境时，向 Owner 索取。
- 连接信息通过环境变量传入，不写进 `application.yml` 或 compose 文件。`application.yml` 没有默认数据源，缺失时 Gateway 启动失败。

`环境要求.md` 至少记录这些内容：

| 内容 | 用途 |
|---|---|
| 共享服务器的地址与登录方式 | 运维、部署、查看日志 |
| 共享库的主机、端口、库名和用户 | 本地运行 Gateway、集成测试 |
| 共享组件（如 Multica）的端口、workspace 和账号名 | 本地运行、联调 |
| 内部项目的仓库路径与主线分支 | 接入既有项目 |
| 共享服务器上现有组件的清单 | 判断哪些可以复用 |

## 共享服务器

口径由 Owner 确认（2026-12-04），对应 `环境要求.md` 的第 1、4、5 条：

- 依赖组件（PostgreSQL、nginx 等）都部署在共享服务器上。**复用现有组件，不再单独部署。**
- 共享服务器上还有其他业务。只做任务必需的改动，不影响其他服务。
- 开发完成后由 Owner 手动引入并改造项目，做测试。

`环境要求.md` 的第 2、3 条（Multica server、本地 multica daemon）属于 V0.1 链路，已经作废，见 [v0.1-legacy.md](v0.1-legacy.md)。

### 与仓库现有文件的差异

- `deploy/docker-compose/forgeops-v2.yml` 自带一个 `postgres:16-alpine` 服务，其中 Gateway 的 `FORGEOPS_DB_URL` 写死为 `postgres:5432`。这与"复用服务器现有 PG"的口径不一致。部署到共享服务器时不要另起 postgres 容器，`FORGEOPS_DB_URL` 应指向服务器上现有的 PG。compose 文件本身还没有按这个口径修改。
- `docs/deployment-v2.md` 描述的是单机自包含的部署栈，同样没有体现复用现有组件的做法。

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
