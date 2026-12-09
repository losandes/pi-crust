import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import {
  safeParseSettlement,
  type TSettlement,
} from '@polyn/pi-crust-core/typedefs'

/** Relative file names to base64 contents; undefined means the path is absent. */
export type TSnapshot = Readonly<Record<string, string>> | undefined

export const placeMachineExamples =
  (source: string) =>
  (directory: string): TSettlement<readonly string[]> => {
    const present = safeParseSettlement(() =>
      lstatSync(directory, { throwIfNoEntry: false }),
    )
    if (present.status === 'error') return present
    if (present.data !== undefined) return { status: 'ok', data: [] }
    const staging = `${directory}.placing-${process.pid}`
    const created = safeParseSettlement(() => {
      mkdirSync(dirname(directory), { recursive: true })
      mkdirSync(staging)
    })
    if (created.status === 'error') return created
    const placed = safeParseSettlement(() => {
      const names = readdirSync(source, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
        .toSorted()
      names.forEach((name) => {
        copyFileSync(join(source, name), join(staging, name))
      })
      renameSync(staging, directory)
      return names
    })
    if (placed.status === 'error')
      safeParseSettlement(() =>
        rmSync(staging, { recursive: true, force: true }),
      )
    return placed
  }

export const placementReport =
  (source: string, directory: string) =>
  (placement: TSettlement<readonly string[]>): readonly string[] =>
    placement.status === 'error'
      ? [
          `  machine examples: not placed in ${resolve(directory)} — ${placement.error.message}`,
          `    copy them by hand from ${resolve(source)}`,
        ]
      : placement.data.length === 0
        ? []
        : [
            `  machine examples: placed ${placement.data.length} file(s) in ${resolve(directory)} — inert until copied to an active name`,
            ...placement.data.map(
              (name) => `    + ${resolve(directory, name)}`,
            ),
          ]

export const readSnapshot = (directory: string): TSnapshot => {
  const entry = lstatSync(directory, { throwIfNoEntry: false })
  if (entry === undefined) return undefined
  if (!entry.isDirectory()) return {}
  return Object.fromEntries(
    readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((file) => file.isFile())
      .map((file) => {
        const path = join(file.parentPath, file.name)
        return [
          relative(directory, path).replaceAll('\\', '/'),
          readFileSync(path).toString('base64'),
        ]
      }),
  )
}

export const snapshotFaults =
  (label: string) =>
  (expected: TSnapshot, found: TSnapshot): readonly string[] => {
    const faults =
      expected === undefined
        ? found === undefined
          ? []
          : ['directory exists, expected none']
        : found === undefined
          ? ['directory is absent']
          : [
              ...Object.keys(expected).flatMap((name) =>
                name in found
                  ? found[name] === expected[name]
                    ? []
                    : [`file differs: ${name}`]
                  : [`missing file ${name}`],
              ),
              ...Object.keys(found)
                .filter((name) => !(name in expected))
                .map((name) => `unexpected file ${name}`),
            ]
    return faults.map((fault) => `${label}: ${fault}`)
  }
