import { appendSteering } from '../../domains/agents'
import { developerNote, handoffDirFor } from '../../domains/handoff'
import { nowIso } from '../../lib/system'
import { insertNote } from '../_data/insert-note'
export const processNote =
  ({
    dbPath,
    say,
  }: Readonly<{ dbPath: string; say: (line: string) => void }>) =>
  ({
    runId,
    runDir,
    note,
    from,
  }: Readonly<{
    runId: string
    runDir: string
    note: string
    from: string
  }>): Readonly<{ text: string; path: string | undefined }> => {
    if (note.trim() === '') return { text: '', path: undefined }
    const at = nowIso()
    const path = appendSteering(handoffDirFor(runDir), developerNote(note, at))
    insertNote({ dbPath })({ runId, note, at, filePath: path, from })
    say(`note recorded in ${path}`)
    return { text: note.trim(), path }
  }
