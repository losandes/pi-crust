import { dirname, join } from 'node:path'
import { z } from 'zod'
import {
  resolveRunDirectory,
  sessionsDirIn,
} from '../../../../../lib/run-directories'
import { safeParseSettlement } from '../../../../../lib/typedefs'
import { fileExists, readText } from '../../../../lib/system'
import { INVOCATION_FILENAME, type TInvocation } from '../use-cases/invocation'

const schema = z.object({
  command: z.string().min(1),
  argv: z.array(z.string()),
  cwd: z.string(),
})
export type TRecordedInvocation =
  | Readonly<{ kind: 'absent' }>
  | Readonly<{ kind: 'earlier-version' }>
  | Readonly<{ kind: 'recorded'; invocation: TInvocation }>
export const recordedInvocation = (sessionDir: string): TRecordedInvocation => {
  const path = join(sessionDir, INVOCATION_FILENAME)
  if (!fileExists(path)) return { kind: 'absent' }
  const parsed = safeParseSettlement(() =>
    schema.parse(JSON.parse(readText(path))),
  )
  return parsed.status === 'ok'
    ? { kind: 'recorded', invocation: parsed.data }
    : { kind: 'earlier-version' }
}
export const sessionDirOf = (dbPath: string, runId: string): string =>
  resolveRunDirectory({ dbPath, sessionsDir: sessionsDirIn(dirname(dbPath)) })(
    runId,
  )
