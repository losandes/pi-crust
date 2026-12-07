import { lstatSync, readlinkSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, parse, sep } from 'node:path'
import { safeParseSettlement } from '../../../../../lib/typedefs'

/** The path the operating system opens or creates for `absolutePath`. */
export const resolveCanonicalPath = (absolutePath: string): string => {
  const existing = safeParseSettlement(() => realpathSync(absolutePath))
  if (existing.status === 'ok') return existing.data
  if (!('code' in existing.error) || existing.error.code !== 'ENOENT') {
    return absolutePath
  }

  // This walk is a local state machine: following a link replaces the pending
  // components and restarts at its root. A bounded link count also catches
  // expanding cycles whose path never repeats.
  let current = parse(absolutePath).root
  let pending = absolutePath.slice(current.length).split(sep).filter(Boolean)
  let links = 0
  while (pending.length > 0) {
    const [component, ...rest] = pending
    const candidate = join(current, component ?? '')
    const entry = safeParseSettlement(() => lstatSync(candidate))
    if (entry.status === 'error') {
      return 'code' in entry.error && entry.error.code === 'ENOENT'
        ? join(candidate, ...rest)
        : absolutePath
    }
    if (entry.data.isSymbolicLink()) {
      const target = safeParseSettlement(() => readlinkSync(candidate))
      if (target.status === 'error' || links >= 40) return absolutePath
      const root = parse(target.data).root
      current = isAbsolute(target.data) ? root : dirname(candidate)
      // Keep `..` pending until links before it have been followed.
      pending = [
        ...target.data.slice(root.length).split(sep).filter(Boolean),
        ...rest,
      ]
      links += 1
    } else {
      current = candidate
      pending = rest
    }
  }

  return current
}
