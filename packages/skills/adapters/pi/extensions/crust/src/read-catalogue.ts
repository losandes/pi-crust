import { parseCatalogue, type TCatalogue } from './parse-catalogue.ts'
import type { TRunCrustList } from './run-crust-list.ts'

export const CATALOGUE_TIMEOUT_MS = 2000
export const CATALOGUE_TTL_MS = 5000
export type TCatalogueFailure = 'crust-not-found' | 'catalogue-unavailable'
export type TCatalogueRead =
  | Readonly<{ status: 'ok'; data: TCatalogue }>
  | Readonly<{ status: 'error'; error: TCatalogueFailure }>

export const createCatalogueReader = (
  deps: Readonly<{ runCrustList: TRunCrustList; now: () => number }>,
) => {
  // This closure owns one in-flight or settled read; no state is shared between activations.
  let entry:
    | Readonly<{ cwd: string; started: number; read: Promise<TCatalogueRead> }>
    | undefined
  return (cwd: string): Promise<TCatalogueRead> => {
    const started = deps.now()
    if (
      entry &&
      entry.cwd === cwd &&
      started - entry.started < CATALOGUE_TTL_MS
    )
      return entry.read
    const read = deps
      .runCrustList({ cwd, timeoutMs: CATALOGUE_TIMEOUT_MS })
      .then((run): TCatalogueRead => {
        if (run.outcome === 'ok') return parseCatalogue(run.stdout)
        return {
          status: 'error',
          error:
            run.outcome === 'not-found'
              ? 'crust-not-found'
              : 'catalogue-unavailable',
        }
      })
    entry = { cwd, started, read }
    return read
  }
}
