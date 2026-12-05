# Docker 验证执行器 Linux 实测（ADR-0014）

- 执行时间：2026-12-06（Asia/Shanghai）
- 环境：GitHub Actions `ubuntu-latest`（真实 Linux + 真实 Docker）；macOS 本机复验（真实 Docker）
- 绑定 commit：`db44e2c`、`944511b`、`b80e5dc`（分支 `dev`）；CI run 47547563562（中间态）、47547907859（通过）
- 决策与修复见 [ADR-0014](../../adr/0014-verification-task-dir-writable-by-container-user.md)。

## 事件与原因

2026-12-06，文本消融实验的推送让 CI 第一次在 Linux 上运行 `DockerVerificationExecutorIT`（run 47545602690）：`benignTaskPassesAndLeavesNoResidue` 失败，良性任务在容器里 `exit=1`，同批其余 30 项集成测试通过。原因：执行器以 `--user 65534:65534` 运行容器，任务目录按进程默认权限创建（属主可写），Linux 上容器内的用户既不是属主也不在同组，写不进唯一的挂载点；macOS 的 Docker 对挂载目录的属主处理宽松，同一测试在开发机上通过，VER-01～VER-28 记录的本机结果因此没有暴露这一点。Owner 当日决定修复。

修复：任务目录创建后放开为 `1777`（sticky，经 `chmod` 子进程设置）；沙箱限制一条不动。修复后 Linux CI 又暴露出第二层：任务写在目录里的产物属容器用户，宿主上的 runner 用户删不掉，JUnit 的临时目录清理失败；测试改为自管任务根目录，结束后用一个无网络的 root 容器执行固定的清理命令（ADR-0010 的保留语义不变，执行器不删产物）。

## 实测结果

| ID | 结果 | 实际执行内容 |
|---|---|---|
| VER-10 | PASS | Linux CI `docker-executor` 作业（run 47547907859）：`DockerVerificationExecutorIT` 8 项全部通过——非白名单镜像拒绝；控制面网络、宿主路径、docker.sock、只读 rootfs 不可达；良性任务 `exit=0` 并产出产物；新增回归测试 `ver10taskDirectoryIsWritableByTheContainerUser` 直接断言任务目录对其他用户有写与执行位（macOS 上也能拦住回退）。本机 macOS 同套 8 项通过 |
| VER-21 | PASS | 同一 IT 的 `ver21…` 用例在 Linux 上通过：同项目任务串行、全局并发排队、结束后无 `forgeops-verify-*` 网络残留；任务根目录由测试自管并在结束后清空 |
| VER-22 | PASS | 同一 IT 的 `ver22…` 用例在 Linux 上通过：相同种子与任务摘要一致，新种子随任务生效 |
| VER-23 | PASS | 同一 IT 的 `ver23…` 用例在 Linux 上通过：栈内 mock 依赖互通、外部出网被拒 |

统一入口与全量复验：

- Linux CI：`mvn -B verify -Dit.test='DockerVerificationExecutorIT'`（surefire 497 + failsafe 8，0 失败 0 错误），run 47547907859，同次推送里 `gateway` 作业（497 + 24 项 PostgreSQL 集成测试）与 `workspace` 作业（TypeScript、仓库规则、提交标题检查）都通过。
- 本机 macOS：`mvn -B verify` 全量 497 + 32（24 项 PostgreSQL + 8 项 Docker 执行器）全部通过，`pnpm check` 11 项通过。
- 中间态如实记录：run 47547563562 上 9 项测试本体全部通过，但 JUnit 收尾报错（宿主删不掉容器用户创建的产物），随后 `b80e5dc` 修掉。

限制说明：任务产物在 Linux 上属容器用户，宿主侧的保留清理流程（ADR-0010 的"清理留审计"）将来在 Linux 上需要特权或经容器执行，本次只改了测试自身的清理；`DockerVerificationExecutor` 的沙箱参数本身没有任何变化。
