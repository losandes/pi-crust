import { expect, test } from 'bun:test'
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadConfig } from '../../domains/config'
import { plain } from '../../lib/terminal'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { runDefinition } from '../../testing/run-command'
import { checkedCatalogueDocument } from '../_use-cases/catalogue'

for (const failure of [
  'malformed',
  'unreadable',
  'missing',
  'unknown',
] as const) {
  for (const json of [false, true]) {
    test.skipIf(failure === 'unreadable' && process.getuid?.() === 0)(
      [
        'given @SC10 a catalogue failure',
        `when listing ${failure} json=${json}`,
        'it should return one diagnostic and no success document',
      ].join(', '),
      async () => {
        // given
        using f = configurationFixture()
        if (failure === 'malformed') writeFileSync(f.config, '[broken')
        if (failure === 'unreadable') chmodSync(f.config, 0)
        if (failure === 'unknown')
          writeFileSync(
            f.config,
            '[lifecycles.bad]\nstages = [{ name = "work", serial = ["no-such-activity"] }]\n',
          )
        silenceTerminal()
        try {
          // when
          const actual = await runDefinition(
            command,
            f.ports,
          )([
            '--config',
            failure === 'missing' ? `${f.config}-absent` : f.config,
            ...(json ? ['--json'] : []),
          ])
          // then
          expect(actual.code).toBe(1)
          expect(actual.warned).toHaveLength(1)
          expect(actual.warned[0]).toStartWith('crust list: ')
          expect(terminalOutput()).toBe('')
        } finally {
          if (failure === 'unreadable') chmodSync(f.config, 0o600)
          restoreTerminal()
        }
      },
    )
  }
}

test(
  [
    'given @SC9 the same merged catalogue',
    'when listing both serializations',
    'it should emit exact JSON and preserve category order',
  ].join(', '),
  async () => {
    // given
    using f = configurationFixture()
    const checked = checkedCatalogueDocument(loadConfig(f.config, f.ports.env))
    expect(checked.status).toBe('ok')
    if (checked.status === 'error') return
    const document = checked.data
    silenceTerminal()
    try {
      // when
      const json = await runDefinition(
        command,
        f.ports,
      )(['--json', '--config', f.config])
      const output = terminalOutput()
      restoreTerminal()
      silenceTerminal()
      const text = await runDefinition(command, f.ports)(['--config', f.config])
      const readable = plain(terminalOutput())
      // then
      expect(json.code).toBe(0)
      expect(text.code).toBe(0)
      expect(output).toBe(`${JSON.stringify(document, undefined, 2)}\n`)
      expect(output).not.toContain('\u001B')
      for (const category of [
        'lifecycles',
        'planners',
        'activities',
        'terminal',
      ] as const) {
        const section =
          readable.split(`\n${category}\n`)[1]?.split('\n\n')[0] ?? ''
        const names = section
          .split('\n')
          .slice(1)
          .filter((line) => line.startsWith('  ') && !line.includes('(none)'))
          .map((line) => line.trim().split(/\s+/)[0])
        expect(names).toEqual(document[category].map((entry) => entry.name))
      }
    } finally {
      restoreTerminal()
    }
  },
)

import {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from '@polyn/pi-crust-core/testing'
import { DEFAULT_CONFIG_PATH } from '../../lib/contracts'
import { invokeDefinition } from '../../testing/definition-fixture.test'
import {
  EMPTY_REPOSITORY_PATH,
  withShippedPackage,
} from '../../testing/shipped-layer'
import { COMMANDS } from '..'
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
    'given catalogue::main',
    'when run against the shipped config with no --config flag',
    'it should print the catalogue and return the success exit code',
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
        expect(actual).toEqual(0)
        expect(terminalOutput()).toContain('gh-pull-request')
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
    'given catalogue::main',
    'when --config names the shipped config explicitly',
    'it should read that path rather than the environment default',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // given
      // when
      // when
      const actual = await withShippedPackage(() =>
        main(['--config', SHIPPED_CONFIG]),
      )

      // then
      expect(actual).toEqual(0)
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given catalogue::main',
    'when the config cannot be read at all',
    'it should report the load failure and return inspection status',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // given
      // when
      // then
      // when
      // then
      expect(
        await main(['--config', join('/does/not/exist', DEFAULT_CONFIG_PATH)]),
      ).toBe(1)
    } finally {
      restoreTerminal()
    }
  },
)
