import { existsSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'

export const PROGRAM_EXTENSION = extname(import.meta.filename)
/** `src` for linked TypeScript source, `runtime` for the built package. */
export const programDirFor = (extension: string): 'src' | 'runtime' =>
  extension === '.ts' ? 'src' : 'runtime'
export const PROGRAM_DIR = programDirFor(PROGRAM_EXTENSION)

/** Nearest directory holding the manifest and the program configuration marker. */
export const findPackageRoot = (
  from: string,
  exists: (path: string) => boolean = existsSync,
  programDir: string = PROGRAM_DIR,
): string | undefined => {
  if (
    exists(join(from, 'package.json')) &&
    exists(join(from, programDir, 'config/crust.config.toml'))
  )
    return from
  const parent = dirname(from)
  return parent === from
    ? undefined
    : findPackageRoot(parent, exists, programDir)
}

const requirePackageRoot = (from: string): string => {
  const root = findPackageRoot(from)
  if (root === undefined) throw new Error(`No pi-crust package above ${from}`)
  return root
}

export const PACKAGE_ROOT = requirePackageRoot(import.meta.dirname)
export const ownProgram = (path: string): string =>
  path.replace(/\.ts$/, PROGRAM_EXTENSION)
/** `programPath` is relative to PROGRAM_DIR, written with its source extension. */
export const packageProgram = (programPath: string): string =>
  resolve(PACKAGE_ROOT, PROGRAM_DIR, ownProgram(programPath))
export const CLI_ENTRY = join(PROGRAM_DIR, ownProgram('cli.ts'))
export const programName = (path: string): string =>
  basename(path).replace(/\.(?:ts|js)$/, '')
export const RUNTIME_PATH = process.execPath
export const RUNTIME_NAME = basename(process.execPath)
