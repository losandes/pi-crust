import { accessSync, constants, statSync } from 'node:fs'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'

export type TFileProbe = 'absent' | 'readable' | 'unreadable' | 'not-a-file'
export type TDirectoryProbe =
  | 'absent'
  | 'present'
  | 'not-a-directory'
  | 'unlistable'
  | 'unreachable'

const absent = (error: unknown): boolean => {
  const code = z.object({ code: z.string() }).safeParse(error).data?.code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

export const probeFile = (path: string): TFileProbe => {
  const stat = safeParseSettlement(() => statSync(path))
  if (stat.status === 'error')
    return absent(stat.error) ? 'absent' : 'unreadable'
  if (!stat.data.isFile()) return 'not-a-file'
  return safeParseSettlement(() => accessSync(path, constants.R_OK)).status ===
    'ok'
    ? 'readable'
    : 'unreadable'
}

export const probeDirectory = (path: string): TDirectoryProbe => {
  const stat = safeParseSettlement(() => statSync(path))
  if (stat.status === 'error')
    return absent(stat.error) ? 'absent' : 'unreachable'
  if (!stat.data.isDirectory()) return 'not-a-directory'
  return safeParseSettlement(() =>
    accessSync(path, constants.R_OK | constants.X_OK),
  ).status === 'ok'
    ? 'present'
    : 'unlistable'
}
