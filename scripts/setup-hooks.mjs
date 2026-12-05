// pnpm install 之后启用本仓库的 git 钩子。已经配置了 hooksPath（例如全局钩子目录）时不覆盖，这时由 CI 兜底。
import { execFileSync } from 'node:child_process'

const git = (...args) => {
  try { return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return null }
}

if (git('rev-parse', '--git-dir') !== null && !git('config', 'core.hooksPath')) git('config', 'core.hooksPath', '.githooks')
