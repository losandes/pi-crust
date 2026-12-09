import type { spawnSync } from 'node:child_process'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'

export type TOsProcess = Readonly<{
  pid: number
  ppid: number
  pgid: number
  zombie: boolean
}>
const rowSchema = z.tuple([
  z.coerce.number().int().positive(),
  z.coerce.number().int().nonnegative(),
  z.coerce.number().int().nonnegative(),
  z.string().min(1),
])
export const parseProcessTable = (psStdout: string): readonly TOsProcess[] =>
  psStdout.split('\n').flatMap((line) => {
    const parsed = rowSchema.safeParse(line.trim().split(/\s+/))
    if (!parsed.success) return []
    const [pid, ppid, pgid, state] = parsed.data
    return [{ pid, ppid, pgid, zombie: state.startsWith('Z') }]
  })

export const resolveOsProcesses =
  (spawn: typeof spawnSync) => (): readonly TOsProcess[] => {
    const result = safeParseSettlement(() =>
      spawn('ps', ['-A', '-o', 'pid=,ppid=,pgid=,stat='], { encoding: 'utf8' }),
    )
    if (result.status === 'error' || result.data.status !== 0) return []
    return parseProcessTable(result.data.stdout).filter(
      (row) => row.pid !== result.data.pid,
    )
  }
