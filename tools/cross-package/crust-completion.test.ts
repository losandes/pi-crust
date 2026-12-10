import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import { COMMANDS } from '../../packages/crust/src/commands'
import { defineArgs } from '../../packages/crust/src/commands/_args/arg-specs'
import { parseArgs } from '../../packages/crust/src/commands/_args/parse-args'
import { runArgSpec } from '../../packages/crust/src/commands/_args/run-args'
import {
  activateWith,
  type TPi,
} from '../../packages/skills/adapters/pi/extensions/crust/index.ts'
import { CRUST_COMMANDS } from '../../packages/skills/adapters/pi/extensions/crust/src/command-names.ts'
import { completeLine } from '../../packages/skills/adapters/pi/extensions/crust/src/complete-line.ts'
import { runCrustList } from '../../packages/skills/adapters/pi/extensions/crust/src/run-crust-list.ts'

test(
  [
    'given the CLI registry',
    'when comparing adapter commands',
    'it should match every name and summary in registry order',
  ].join(', '),
  () => {
    // given
    const expected = COMMANDS.filter(({ name }) => name !== '--version').map(
      ({ name, summary }) => ({ name, summary }),
    )
    // when
    // then
    expect(CRUST_COMMANDS).toEqual(expected)
  },
)

test(
  [
    'given a Lifecycle without a dedicated command',
    'when accepting and parsing its suggestion',
    'it should be valid crust run syntax with the request as one argument',
  ].join(', '),
  () => {
    // given
    const suggestion = completeLine({
      status: 'ok',
      data: {
        lifecycles: [{ name: 'nightly-audit', description: 'Audit.' }],
        activities: [],
      },
    })('ni')[0]
    const request = 'fix the "guest" redirect'
    const argv = (suggestion?.value.trim().split(' ') ?? []).slice(1)
    // when
    const result = parseArgs(defineArgs(runArgSpec))([...argv, request])
    // then
    expect(suggestion?.value).toBe('run --lifecycle nightly-audit ')
    expect(result.status).toBe('ok')
    if (result.status === 'ok') {
      expect(result.data.lifecycle).toBe('nightly-audit')
      expect(result.data.prompt).toBe(request)
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a repository-only Lifecycle and the real CLI',
    'when completing across configuration changes',
    'it should reuse then refresh the live catalogue and degrade safely on invalid TOML',
  ].join(', '),
  async () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'crust-live-completion-'))
    try {
      const repo = join(dir, 'repo')
      const machine = join(dir, 'machine')
      mkdirSync(repo)
      mkdirSync(machine)
      execFileSync('git', ['init', '--quiet', repo])
      const table = (name: string) =>
        `\n[lifecycles.${name}]\ndescription = "Audit the night's changes."\nstages = [{ name = "work", serial = ["plan"] }]\n`
      const config = join(repo, 'pi-crust.toml')
      writeFileSync(config, table('nightly-audit'))
      const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`
      const command = join(dir, 'crust')
      writeFileSync(
        command,
        `#!/bin/sh\nunset CRUST_HOME CRUST_CONFIG CRUST_PACKAGE_CONFIG\nexport CRUST_MACHINE_CONFIG=${quote(machine)}\nexec bun ${quote(resolve('packages/crust/src/cli.ts'))} "$@"\n`,
      )
      chmodSync(command, 0o700)
      let registrations: Parameters<TPi['registerCommand']>[] = []
      let clock = 0
      activateWith({
        runCrustList: runCrustList(command),
        cwd: () => repo,
        now: () => clock,
        sleep: async () => {},
        warn: () => {},
        readSkillFile: () => ({ status: 'ok', data: '' }),
      })({
        registerCommand: (...args) => {
          registrations = [...registrations, args]
        },
        getCommands: () => [],
        sendUserMessage: () => {},
      })
      const registered = registrations[0]
      if (!registered) throw new Error('command was not registered')
      const complete = registered[1].getArgumentCompletions
      // when
      const initial = await complete('ni')
      writeFileSync(
        config,
        readFileSync(config, 'utf8') + table('nightly-report'),
      )
      clock = 4999
      const reused = await complete('ni')
      clock = 5000
      const refreshed = await complete('ni')
      writeFileSync(config, '[not valid TOML')
      clock = 10000
      const commands = await complete('re')
      const unavailable = await complete('run --lifecycle ')
      // then
      expect(initial).toEqual([
        {
          label: 'nightly-audit',
          value: 'run --lifecycle nightly-audit ',
          description: "Lifecycle: Audit the night's changes.",
        },
      ])
      expect(reused).toEqual(initial)
      expect(refreshed.map(({ label }) => label)).toEqual([
        'nightly-audit',
        'nightly-report',
      ])
      expect(commands.map(({ label }) => label)).toEqual([
        'resume',
        'report',
        'report-json',
      ])
      expect(unavailable).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
