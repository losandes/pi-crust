import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EXIT } from '../../lib/contracts/index'
import { invokeDefinition } from '../../testing/definition-fixture.test'
import { runDefinition } from '../../testing/run-command'
import {
  EMPTY_REPOSITORY_PATH,
  withShippedPackage,
} from '../../testing/shipped-layer'
import {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from '../../testing/terminal-capture'
import { COMMANDS } from '..'
import { renderUsage } from '../_args/render-usage'
import command from './index'

const main = (argv: readonly string[]) =>
  invokeDefinition(command, {
    env: process.env,
    cwd: process.cwd(),
    repositoryRoot: process.cwd(),
    commands: COMMANDS,
  })(argv)

const SHIPPED_CONFIG = EMPTY_REPOSITORY_PATH

test(
  [
    'given commands mode and a missing config',
    'when help runs',
    'it should print every definition',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // when
      const result = await main([
        '--commands',
        '--config',
        '/absent/config.toml',
      ])
      // then
      expect(result).toBe(0)
      expect(terminalOutput()).toContain('init')
      expect(terminalOutput()).toContain('set pi-crust up in this repository')
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given help::main',
    'when run with no further arguments',
    'it should print the whole reference and exit success',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // given
      // when
      const actual = await withShippedPackage(() =>
        main(['--config', SHIPPED_CONFIG]),
      )

      // then
      expect(actual).toBe(EXIT.SUCCESS)
      expect(terminalOutput()).toContain('lifecycles')
      expect(terminalOutput()).toContain('run')
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given help::main',
    'when a documented recipe is named',
    "it should print only that recipe's entry and exit success",
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // given
      // when
      const actual = await withShippedPackage(() =>
        main(['--config', SHIPPED_CONFIG, 'run']),
      )

      // then
      expect(actual).toBe(EXIT.SUCCESS)
      expect(terminalOutput()).toContain('--lifecycle')
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given help::main',
    'when an unknown recipe is named',
    'it should exit with the usage code',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // given
      // when
      const actual = await withShippedPackage(() =>
        main(['--config', SHIPPED_CONFIG, 'nonsuch']),
      )

      // then
      expect(actual).toBe(EXIT.USAGE)
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given help::main',
    'when the configuration cannot be read',
    'it should still print the recipe reference and exit success',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // given
      // when
      const actual = await main(['--config', '/nope/missing.toml'])

      // then
      expect(actual).toBe(EXIT.SUCCESS)
      expect(terminalOutput()).toContain('run')
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given help::main',
    'when run with no --config flag and no CRUST_CONFIG set',
    'it should fall back to the built-in default path',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // given
      const originalCrustConfig = process.env.CRUST_CONFIG
      delete process.env.CRUST_CONFIG

      // when
      const cwd = process.cwd()
      const directory = mkdtempSync(join(tmpdir(), 'crust-help-default-'))
      process.chdir(directory)
      const actual = await withShippedPackage(() => main([]))
      process.chdir(cwd)
      rmSync(directory, { recursive: true, force: true })

      // then
      try {
        expect(actual).toBe(EXIT.SUCCESS)
        expect(terminalOutput()).toContain('run')
      } finally {
        if (originalCrustConfig !== undefined) {
          // biome-ignore lint/plugin/no-object-mutation: restoring the environment this test borrowed
          process.env.CRUST_CONFIG = originalCrustConfig
        }
      }
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given help::main',
    'when run with no --config flag but CRUST_CONFIG set',
    'it should read the path from the environment',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // given
      const originalCrustConfig = process.env.CRUST_CONFIG
      // biome-ignore lint/plugin/no-object-mutation: process.env is the external API main() reads through configPathFromEnv
      process.env.CRUST_CONFIG = SHIPPED_CONFIG

      // when
      const actual = await withShippedPackage(() => main([]))

      // then
      try {
        expect(actual).toBe(EXIT.SUCCESS)
        expect(terminalOutput()).toContain('lifecycles')
      } finally {
        if (originalCrustConfig === undefined) {
          delete process.env.CRUST_CONFIG
        } else {
          // biome-ignore lint/plugin/no-object-mutation: restoring the environment this test borrowed
          process.env.CRUST_CONFIG = originalCrustConfig
        }
      }
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given an unknown help topic',
    'when refused before loading configuration',
    'it should print the command diagnostic usage and hint',
  ].join(', '),
  async () => {
    // given
    const argv = ['nonsuch', '--config', '/absent/help-fixture.toml']
    // when
    const result = await runDefinition(command, { commands: COMMANDS })(argv)
    // then
    expect(result.code).toBe(2)
    expect(result.warned).toHaveLength(3)
    expect(result.warned[0]).toContain('crust help: no such recipe "nonsuch"')
    expect(result.warned[1]).toBe(renderUsage(command))
    expect(result.warned[2]).toBe('Run `crust help help` for every argument.')
  },
)
