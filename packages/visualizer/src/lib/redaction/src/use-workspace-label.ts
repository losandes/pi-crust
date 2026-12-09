import { useEffect, useMemo, useState } from 'react'
import { redaction, type TRedactionStore } from './redaction-store'

export const createUseWorkspaceLabel =
  (store: Readonly<Pick<TRedactionStore, 'base'>>) =>
  (workspace: string | undefined): string | undefined => {
    const request = useMemo(() => ({ workspace }), [workspace])
    const [result, setResult] =
      useState<
        Readonly<{
          request: typeof request
          label: string
        }>
      >()

    useEffect(() => {
      if (workspace === undefined || workspace === '') return
      // Effect-local lifecycle state prevents an old request updating a new argument.
      let active = true
      void store.base().then(
        (redactor) => {
          if (active) setResult({ request, label: redactor.label(workspace) })
        },
        () => undefined,
      )
      return () => {
        active = false
      }
    }, [request, workspace])

    return result?.request === request ? result.label : undefined
  }

export const useWorkspaceLabel = createUseWorkspaceLabel(redaction)
