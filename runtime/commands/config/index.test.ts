import { expect, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { configProvenance } from '../../domains/config'
import { plain } from '../../lib/terminal'
import { configText } from '../../testing/config-document'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { runDefinition } from '../../testing/run-command'
import {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from '../../testing/terminal-capture'
import command from './index'

for (const json of [false, true]) {
  test(
    [
      `given #277 SC5 SC7 a loading configuration and json=${json}`,
      'when listing effective settings',
      'it should print exactly the provenance records in the requested format',
    ].join(', '),
    async () => {
      // given
      using f = configurationFixture()
      writeFileSync(
        f.config,
        configText({
          defaults: { color: 'cyan' },
          activities: [{ name: 'build', color: 'lime' }],
          lanes: { engineer: { color: 'blue' }, code: { color: 'green' } },
        }),
      )
      const entries = configProvenance(f.config)
      silenceTerminal()
      try {
        // when
        const result = await runDefinition(
          command,
          f.ports,
        )(['--config', f.config, ...(json ? ['--json'] : [])])
        const output = terminalOutput()
        // then
        expect(result.code).toBe(0)
        if (json) {
          expect(JSON.parse(output)).toEqual(entries)
          expect(output).toBe(`${JSON.stringify(entries, undefined, 2)}\n`)
          expect(output).not.toContain('\u001B')
          const unset = JSON.parse(output).find(
            (entry: Readonly<{ key: string }>) =>
              entry.key === 'terminal.gh-pull-request.delivery.remote',
          )
          expect(Object.hasOwn(unset, 'value')).toBe(false)
        } else {
          const lines = plain(output).trimEnd().split('\n')
          expect(lines).toHaveLength(entries.length)
          for (const [index, entry] of entries.entries()) {
            expect(lines[index]).toStartWith(entry.key)
            expect(lines[index]).toEndWith(`— ${entry.source}`)
            if (entry.value === undefined)
              expect(lines[index]).toContain('(not set)')
          }
        }
      } finally {
        restoreTerminal()
      }
    },
  )
}

test(
  [
    'given #277 SC5 a repository themes table producing a notice',
    'when listing settings as JSON',
    'it should keep notices outside the JSON document',
  ].join(', '),
  async () => {
    // given
    using f = configurationFixture()
    writeFileSync(
      f.config,
      configText({ themes: { custom: { stylesheet: 'x.css' } } }),
    )
    silenceTerminal()
    try {
      // when
      const result = await runDefinition(
        command,
        f.ports,
      )(['--config', f.config, '--json'])
      // then
      expect(result.code).toBe(0)
      expect(Array.isArray(JSON.parse(terminalOutput()))).toBe(true)
      expect(terminalOutput()).not.toContain('themes are read only')
      expect(result.warned.join('\n')).toContain('themes are read only')
    } finally {
      restoreTerminal()
    }
  },
)

for (const json of [false, true]) {
  test(
    [
      `given #277 SC3 SC6 an unknown reviewer lane and json=${json}`,
      'when listing settings',
      'it should fail and report the closed lane set without JSON records',
    ].join(', '),
    async () => {
      // given
      using f = configurationFixture()
      writeFileSync(
        f.config,
        configText({ lanes: { reviewer: { color: 'red' } } }),
      )
      silenceTerminal()
      try {
        // when
        const result = await runDefinition(
          command,
          f.ports,
        )(['--config', f.config, ...(json ? ['--json'] : [])])
        // then
        expect(result.code).not.toBe(0)
        const diagnostic = json ? result.warned.join('\n') : terminalOutput()
        expect(diagnostic).toContain('reviewer')
        expect(diagnostic).toContain('the lanes are engineer, code')
        if (json) expect(terminalOutput()).toBe('')
      } finally {
        restoreTerminal()
      }
    },
  )
}

for (const invalid of [false, true])
  test(
    [
      `given config input valid=${!invalid}`,
      'when rendered',
      'it should show provenance or the file diagnostic',
    ].join(', '),
    async () => {
      // given
      using f = configurationFixture()
      silenceTerminal()
      try {
        // when
        const result = await runDefinition(
          command,
          f.ports,
        )(['--config', invalid ? `${f.config}-absent` : f.config])
        // then
        expect(result.code).toBe(invalid ? 1 : 0)
        expect(terminalOutput()).toContain(
          invalid ? 'absent' : 'defaults.data_dir',
        )
      } finally {
        restoreTerminal()
      }
    },
  )
