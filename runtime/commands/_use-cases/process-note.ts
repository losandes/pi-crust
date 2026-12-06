import { appendSteering } from '../../domains/agents'
import { developerNote, handoffDirFor } from '../../domains/handoff'
import {
  DECISION_LABELS,
  type TRunEndStatus,
  type TSteeringLabel,
} from '../../lib/contracts'
import { nowIso } from '../../lib/system'
import { insertNote } from '../_data/insert-note'
export const processNote =
  ({
    dbPath,
    from,
    say,
  }: Readonly<{ dbPath: string; from: string; say: (line: string) => void }>) =>
  ({
    runId,
    runDir,
    note,
    label,
    status,
  }: Readonly<{
    runId: string
    runDir: string
    note: string
    label: TSteeringLabel
    status?: TRunEndStatus | undefined
  }>): Readonly<{ text: string; path: string | undefined }> => {
    const text = note.trim()
    if (text === '' && !DECISION_LABELS.some((decision) => decision === label))
      return { text, path: undefined }
    const at = nowIso()
    const path =
      text === ''
        ? undefined
        : appendSteering(
            handoffDirFor(runDir),
            developerNote({ label, from, at, note: text }),
          )
    insertNote({ dbPath })({
      runId,
      label,
      status,
      note: text,
      at,
      filePath: path ?? '',
      from,
    })
    if (path !== undefined) say(`note recorded in ${path}`)
    return { text, path }
  }
