import { useEffect, useRef, useState } from 'react'
import { fetchCurrentColors } from '../io/fetch-current-colors'
import type { TCurrentColors } from '../typedefs/current-colors'
import type { TColorRequest } from './current-colors'

export type TUseCurrentColors = (
  requests: readonly TColorRequest[],
) => ReadonlyMap<string, TCurrentColors>

export const createUseCurrentColors =
  (
    fetchColors: (workspace: string, runId: string) => Promise<TCurrentColors>,
  ): TUseCurrentColors =>
  (requests) => {
    const asked = useRef(new Set<string>())
    const [answers, setAnswers] = useState<ReadonlyMap<string, TCurrentColors>>(
      () => new Map(),
    )
    useEffect(() => {
      requests.forEach(({ key, workspace, runId }) => {
        if (asked.current.has(key)) return
        asked.current.add(key)
        void fetchColors(workspace, runId).then((answer) => {
          setAnswers((previous) => new Map([...previous, [key, answer]]))
        })
      })
      // No cleanup: StrictMode replays this effect, but must keep its one answer.
    }, [requests])
    return answers
  }

export const useCurrentColors = createUseCurrentColors(fetchCurrentColors)
