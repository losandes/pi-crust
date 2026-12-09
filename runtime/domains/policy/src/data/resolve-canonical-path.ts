import { lstatSync, readlinkSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, parse, sep } from 'node:path'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'

/** The path the operating system opens or creates for `absolutePath`. */
export const resolveCanonicalPath = (absolutePath: string): string => {
  const existing = safeParseSettlement(() => realpathSync(absolutePath))
  if (existing.status === 'ok') return existing.data
  if (!('code' in existing.error) || existing.error.code !== 'ENOENT') {
    return absolutePath
  }

  const walk = (
    current: string,
    pending: readonly string[],
    links: number,
  ): string => {
    const [component, ...rest] = pending
    if (component === undefined) return current
    const candidate = join(current, component)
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
      // Keep `..` pending until links before it have been followed.
      return walk(
        isAbsolute(target.data) ? root : dirname(candidate),
        [...target.data.slice(root.length).split(sep).filter(Boolean), ...rest],
        links + 1,
      )
    }

    return walk(candidate, rest, links)
  }

  const root = parse(absolutePath).root
  return walk(
    root,
    absolutePath.slice(root.length).split(sep).filter(Boolean),
    0,
  )
}
