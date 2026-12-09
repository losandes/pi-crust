#!/usr/bin/env bun
/**
 * make-config — generate the repository's commented pi-crust.toml template.
 *
 * Usage:
 *     bun <pi-crust>/runtime/domains/setup/src/use-cases/make-config.ts [--force]
 */

import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { PACKAGE_ROOT } from '../../../../lib/system'

const TEMPLATE = join(PACKAGE_ROOT, 'templates', 'project/pi-crust.toml')

export type TMakeConfigDeps = Readonly<{
  root: string
  template: string
  write: (text: string) => unknown
}>

export const main =
  (deps: TMakeConfigDeps) =>
  (argv: readonly string[]): number => {
    const say = (line: string): void => {
      deps.write(`${line}\n`)
    }
    const force = argv.includes('--force')
    const destination = join(deps.root, 'pi-crust.toml')
    if (existsSync(destination) && !force) {
      say(`${destination} already exists — use --force to overwrite`)
      return 1
    }
    mkdirSync(dirname(destination), { recursive: true })
    copyFileSync(deps.template, destination)
    say(`wrote ${destination}`)
    return 0
  }

const LIVE_DEPS: TMakeConfigDeps = {
  root: process.cwd(),
  template: TEMPLATE,
  write: process.stdout.write.bind(process.stdout),
}
if (import.meta.main) process.exit(main(LIVE_DEPS)(process.argv.slice(2)))
