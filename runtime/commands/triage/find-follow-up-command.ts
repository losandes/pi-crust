import { readRunState } from '../../domains/trace/index'
import { resolveLookupPaths } from '../../domains/workspace/index'
import type { TPiCrustConfig } from '../../lib/contracts/index'
import type { TEnv } from '../../lib/system/index'
import { adviceCommand } from './advice'

export const findFollowUpCommand =
  (deps: Readonly<{ repoRoot: string; env: TEnv }>) =>
  (
    cfg: Readonly<Pick<TPiCrustConfig, 'defaults' | 'observability'>>,
    runId: string,
    prompt: string,
  ): string | undefined => {
    const state = readRunState(
      resolveLookupPaths(cfg, deps.repoRoot, deps.env).db,
      runId,
    )
    return state === undefined ? undefined : adviceCommand(state, prompt)
  }
