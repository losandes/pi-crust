#!/usr/bin/env bun
/** Verify a disposable fresh install: the exact file set, inactive tasks and a usable catalogue. */
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { readSnapshot, snapshotFaults } from '../runtime/domains/setup'
import { machineConfigDir } from '../runtime/lib/system'
import { envExampleFaults, installFaults } from './install-faults'

export type TCheckInstallDeps = Readonly<{
  packageRoot: string
  stdio: 'inherit' | 'ignore'
  warn: (text: string) => unknown
}>

export const main =
  ({ packageRoot, stdio, warn }: TCheckInstallDeps) =>
  (): number => {
    const probe = mkdtempSync(join(tmpdir(), 'crust-check-install-'))
    const home = mkdtempSync(join(tmpdir(), 'crust-check-home-'))
    try {
      const installed = spawnSync(
        'bun',
        [join(packageRoot, 'runtime/cli.ts'), 'init', '--yes'],
        {
          cwd: probe,
          env: {
            ...Object.fromEntries(
              Object.entries(process.env).filter(
                ([key]) => key !== 'CRUST_HOME',
              ),
            ),
            HOME: home,
            CRUST_MACHINE_CONFIG: '',
            CRUST_SKIP_MACHINE_CONFIG: '',
          },
          stdio,
        },
      )
      if (installed.status !== 0) {
        warn(
          `check-install: install.ts exited ${installed.status ?? 1} — nothing to compare\n`,
        )
        return 2
      }
      const path = join(probe, 'pi-crust.toml')
      const files = readdirSync(probe, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) =>
          join(entry.parentPath, entry.name)
            .slice(probe.length + 1)
            .replaceAll('\\', '/'),
        )
      const exampleTemplate = readFileSync(
        join(packageRoot, 'templates/project/env.pi-crust.example'),
        'utf8',
      )
      const examplePath = join(probe, '.env.pi-crust.example')
      const faults = installFaults({
        example: existsSync(examplePath)
          ? readFileSync(examplePath, 'utf8')
          : '',
        exampleTemplate,
        files,
        installed: existsSync(path) ? readFileSync(path, 'utf8') : '',
        template: readFileSync(
          join(packageRoot, 'templates/project/pi-crust.toml'),
          'utf8',
        ),
      })
      const {
        CRUST_HOME: _home,
        CRUST_CONFIG: _config,
        CRUST_PACKAGE_CONFIG: _package,
        ...environment
      } = process.env
      const listed = spawnSync(
        'bun',
        [
          join(packageRoot, 'runtime/cli.ts'),
          'list',
          '--config',
          'pi-crust.toml',
        ],
        {
          cwd: probe,
          env: {
            ...environment,
            HOME: home,
            CRUST_MACHINE_CONFIG: join(probe, 'no-machine-config'),
          },
          stdio,
        },
      )
      const all = [
        ...faults,
        ...envExampleFaults({
          example: exampleTemplate,
          reference: readFileSync(
            join(packageRoot, 'references/config.md'),
            'utf8',
          ),
        }),
        ...snapshotFaults('machine examples after a fresh install')(
          readSnapshot(join(packageRoot, 'templates/machine/config')),
          readSnapshot(machineConfigDir({ HOME: home })),
        ),
        ...(listed.status === 0
          ? []
          : [`list.ts exited ${listed.status ?? 1} after a fresh install`]),
      ]
      all.forEach((fault) => {
        warn(`check-install: ${fault}\n`)
      })
      return all.length === 0 ? 0 : 1
    } finally {
      rmSync(home, { recursive: true, force: true })
      rmSync(probe, { recursive: true, force: true })
    }
  }

if (import.meta.main)
  process.exit(
    main({
      packageRoot: resolve(import.meta.dir, '..'),
      stdio: 'inherit',
      warn: process.stderr.write.bind(process.stderr),
    })(),
  )
