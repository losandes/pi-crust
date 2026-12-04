import { post, scope, type TWriteResult } from '@/lib/api-client'

/** Resume through the same command as the terminal, preserving its recorded invocation. */
export const sendResume = (
  runId: string,
  workspace?: string,
  note?: string,
): Promise<TWriteResult> =>
  post(`/api/sessions/${encodeURIComponent(runId)}/resume${scope(workspace)}`, {
    note: note ?? '',
  })
