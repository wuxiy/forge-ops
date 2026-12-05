# AGENTS.md

ForgeOps 2.0 是受控的工程反馈闭环（实验验证期，不是生产平台）：Gateway 是唯一事实源，驱动 Paseo Runtime 执行 Agent，产出 Draft PR，合并前必过 PR 门禁。仓库结构、命令、配置见 [README.md](README.md)。

## 协作规则（Owner 确认）

- 先给精简、可验证的验收清单，经 Owner 确认后再开发。范围、升级、仓库、入口由 Owner 定；其余细节自行假设并写明。
- 实跑验证并留证：证据写 `docs/evidence/v2.0/` 并登记，结果更新到 `docs/forgeops-2.0-acceptance-checklist.md`。SKIPPED、ENV_BLOCKED 不算通过；单元测试、模拟回调、服务启动都不能替代真实闭环。
- 完成后推送 `origin/dev`；`main` 只接收从 `dev` 来的合并。
- 改 2.0 的不可变决议或代码安全轨，先在 `docs/adr/` 写 ADR；新需求先对照实施计划第 3 节"明确不做"。
- 真实试点仓库、凭证、GitHub 接入，须 Owner 指定后才能进行。

## 环境信息

- 服务器地址、登录方式、内网域名、口令、内部项目标识，只放本地 `环境要求.md`（不入库）。新克隆没有这个文件，向 Owner 索取。

## 质量检查

- `pnpm check`：类型检查、测试和仓库规则。
- Gateway：`cd gateway/forgeops-gateway && mvn test`；带库集成测试 `mvn verify` 需设 `FORGEOPS_DB_URL/USER/PASSWORD`，测试自己建临时 schema。
