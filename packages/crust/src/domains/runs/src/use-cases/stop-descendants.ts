import type { TOsProcess } from '../data/resolve-os-processes'

export const STOP_GRACE_MS = 2000
export const STOP_KILL_CONFIRM_MS = 500
export const STOP_POLL_MS = 100
export type TStopTargets = Readonly<{
  pids: readonly number[]
  groups: readonly number[]
}>
export type TStopOutcome = Readonly<{
  signalled: number
  killed: number
  survivors: readonly number[]
}>
export type TStopPorts = Readonly<{
  list: () => readonly TOsProcess[]
  kill: (pid: number, signal: 'SIGTERM' | 'SIGKILL') => void
  sleep: (ms: number) => void
  now: () => number
}>

export const stopTargets = (
  rows: readonly TOsProcess[],
  rootPid: number,
): TStopTargets => {
  const reachesRoot = (pid: number, visited: readonly number[]): boolean => {
    if (pid === rootPid) return true
    if (visited.includes(pid)) return false
    const parent = rows.find((row) => row.pid === pid)?.ppid
    return parent !== undefined && reachesRoot(parent, [...visited, pid])
  }
  const descendants = rows.filter(
    (row) => row.pid !== rootPid && !row.zombie && reachesRoot(row.ppid, []),
  )
  return {
    pids: descendants.map((row) => row.pid),
    groups: descendants
      .filter((row) => row.pid === row.pgid)
      .map((row) => row.pid),
  }
}
export const survivorsOf = (
  rows: readonly TOsProcess[],
  targets: TStopTargets,
): readonly number[] =>
  rows
    .filter(
      (row) =>
        !row.zombie &&
        (targets.pids.includes(row.pid) || targets.groups.includes(row.pgid)),
    )
    .map((row) => row.pid)

export const stopDescendants =
  (ports: TStopPorts) =>
  (rootPid: number): TStopOutcome => {
    const targets = stopTargets(ports.list(), rootPid)
    if (targets.pids.length === 0)
      return { signalled: 0, killed: 0, survivors: [] }
    const signalled = new Set<number>()
    const killed = new Set<number>()
    for (const group of targets.groups) ports.kill(-group, 'SIGTERM')
    const terminate = (pid: number) => {
      if (signalled.has(pid)) return
      ports.kill(pid, 'SIGTERM')
      signalled.add(pid)
    }
    targets.pids.forEach(terminate)
    const confirmedList = (deadline: number): readonly TOsProcess[] => {
      const listed = ports.list()
      if (survivorsOf(listed, targets).length > 0) return listed
      // A process scan can miss an exiting parent and its newly forked child.
      // Confirm an empty scan before declaring the target groups gone.
      const remaining = deadline - ports.now()
      if (remaining > 0) ports.sleep(Math.min(STOP_POLL_MS, remaining))
      return ports.list()
    }
    const graceEnd = ports.now() + STOP_GRACE_MS
    // This cursor follows successive OS snapshots while the event loop is blocked.
    let rows = confirmedList(graceEnd)
    while (survivorsOf(rows, targets).length > 0) {
      survivorsOf(rows, targets).forEach(terminate)
      if (ports.now() >= graceEnd) break
      ports.sleep(STOP_POLL_MS)
      rows = confirmedList(graceEnd)
    }
    const killRemaining = () => {
      const survivors = survivorsOf(rows, targets)
      for (const group of targets.groups) {
        if (
          rows.some((row) => survivors.includes(row.pid) && row.pgid === group)
        )
          ports.kill(-group, 'SIGKILL')
      }
      for (const pid of survivors) {
        ports.kill(pid, 'SIGKILL')
        killed.add(pid)
      }
    }
    const confirmEnd = ports.now() + STOP_KILL_CONFIRM_MS
    while (survivorsOf(rows, targets).length > 0) {
      killRemaining()
      rows = confirmedList(confirmEnd)
      if (survivorsOf(rows, targets).length === 0 || ports.now() >= confirmEnd)
        break
      ports.sleep(STOP_POLL_MS)
    }
    return {
      signalled: signalled.size,
      killed: killed.size,
      survivors: survivorsOf(rows, targets),
    }
  }
