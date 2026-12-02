import { z } from 'zod'

export type TRunProcess = Readonly<{ pid: number; open: boolean }>
export type TRunLiveness = 'alive' | 'dead' | 'unknown'
export const DIED_REASON =
  "the run's process is gone and it never closed its record — it was killed or it crashed"

export const pidAlive =
  (kill: (pid: number, signal: 0) => unknown) =>
  (pid: number): boolean => {
    // biome-ignore lint/plugin/no-intermediate-try-catch: the OS probe throws ESRCH for an absent pid; other failures do not establish death
    try {
      kill(pid, 0)
      return true
    } catch (error) {
      return !z.object({ code: z.literal('ESRCH') }).safeParse(error).success
    }
  }

export const runLiveness =
  (alive: (pid: number) => boolean) =>
  (rows: readonly TRunProcess[]): TRunLiveness =>
    rows.length === 0
      ? 'unknown'
      : rows.some((row) => row.open && alive(row.pid))
        ? 'alive'
        : 'dead'

export const presentedStatus = (
  stored: string,
  liveness: TRunLiveness,
): string => (stored === 'running' && liveness === 'dead' ? 'fail' : stored)
