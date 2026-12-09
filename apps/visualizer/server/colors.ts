import type { spawn } from 'node:child_process'
import { devNull } from 'node:os'
import { join } from 'node:path'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import { crustRuntime, NO_RUNTIME, PROGRAM_EXTENSION } from './writes.ts'

/** What configuration currently gives, by name. A name with no colour is absent. */
export type TCurrentColors = Readonly<{
  /** Activities, Planners and terminal Activities, keyed by name. */
  activities: Readonly<Record<string, string>>
  /** Lanes, keyed by name: `engineer`, `code`. */
  lanes: Readonly<Record<string, string>>
  /** Empty when the colours were determined; otherwise why they were not. */
  problem: string
}>

export type TColorPorts = Readonly<{
  env: Readonly<Record<string, string | undefined>>
  spawnChild: typeof spawn
}>

export const UNREADABLE_LISTING =
  'cannot read the output of crust config --json as a list of settings'
export const RUN_REQUIRED =
  'run is required: name the run whose colours to report as ?run=<run_id>'

/** Where the listing is asked, and whether it may look for a repository there. */
export type TListingPlace = Readonly<{
  cwd: string
  /** False: the listing is told to read no repository configuration. */
  findRepository: boolean
}>

export type TColorRoots = Readonly<{
  /** The run's own roots, most preferred first. */
  recorded: readonly (string | undefined)[]
  /** The watched workspace's root. */
  workspace: string | undefined
  /** The directory holding the watched database. */
  store: string
}>

export const colorDirectory =
  (isDirectory: (path: string) => boolean) =>
  (roots: TColorRoots): TListingPlace => {
    const recorded = roots.recorded.filter(
      (root): root is string => root !== undefined && root.trim() !== '',
    )
    const candidates =
      recorded.length > 0
        ? recorded
        : [roots.workspace].filter(
            (root): root is string => root !== undefined && root.trim() !== '',
          )
    const cwd = candidates.find(isDirectory)
    return cwd === undefined
      ? { cwd: roots.store, findRepository: false }
      : { cwd, findRepository: true }
  }

const emptyColors = (problem: string): TCurrentColors => ({
  activities: {},
  lanes: {},
  problem,
})

export const colorsFromListing = (stdout: string): TCurrentColors => {
  const parsed = safeParseSettlement(() => JSON.parse(stdout))
  if (parsed.status === 'error') return emptyColors(UNREADABLE_LISTING)
  const listing = z
    .array(
      z.object({
        key: z.string(),
        source: z.string(),
        value: z.unknown().optional(),
      }),
    )
    .safeParse(parsed.data)
  if (!listing.success) return emptyColors(UNREADABLE_LISTING)
  const byName = (pattern: RegExp): Readonly<Record<string, string>> =>
    Object.fromEntries(
      listing.data.flatMap(({ key, value }) => {
        if (typeof value !== 'string' || value.trim() === '') return []
        const name = pattern.exec(key)?.[1]
        return name === undefined ? [] : [[name, value]]
      }),
    )
  return {
    activities: byName(/^(?:activities|planners|terminal)\.(.+)\.color$/),
    lanes: byName(/^lanes\.(.+)\.color$/),
    problem: '',
  }
}

export const currentColors =
  ({ env, spawnChild }: TColorPorts) =>
  (place: TListingPlace): Promise<TCurrentColors> => {
    const runtime = crustRuntime(env)
    if (runtime === undefined) return Promise.resolve(emptyColors(NO_RUNTIME))
    const listing = place.findRepository
      ? ['config', '--json']
      : ['config', '--json', '--config', devNull]
    const spawned = safeParseSettlement(() =>
      spawnChild(
        process.execPath,
        [join(runtime, `cli${PROGRAM_EXTENSION}`), ...listing],
        { cwd: place.cwd, stdio: ['ignore', 'pipe', 'pipe'], env },
      ),
    )
    if (spawned.status === 'error')
      return Promise.resolve(emptyColors(spawned.error.message))
    const child = spawned.data
    return new Promise((resolve) => {
      // Stream events arrive independently; both accumulators belong to this child alone.
      let stdout = ''
      let stderr = ''
      child.stdout?.on('data', (chunk: Buffer | string) => {
        stdout += chunk.toString()
      })
      child.stderr?.on('data', (chunk: Buffer | string) => {
        stderr += chunk.toString()
      })
      child.on('error', (error) => resolve(emptyColors(error.message)))
      child.on('close', (code) =>
        resolve(
          code === 0
            ? colorsFromListing(stdout)
            : emptyColors(
                stderr.trim() ||
                  `crust config --json exited with status ${code ?? -1}`,
              ),
        ),
      )
    })
  }
