import { expect, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { devNull } from 'node:os'
import { join } from 'node:path'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { defineArgs } from '../_args/arg-specs'
import { parseArgs } from '../_args/parse-args'
import { runArgSpec } from '../_args/run-args'
import { runPlanned, runRequest } from './run-request'

for (const mode of [
  'inline',
  'path',
  'file',
  'typed',
  'outside',
  'environment',
  'default',
  'base',
  'scope',
] as const)
  test(
    [
      `given a run request ${mode}`,
      'when resolved',
      'it should preserve options and resolve only prompt and configuration selection',
    ].join(', '),
    () => {
      // given
      using f = configurationFixture()
      const file = join(f.root, 'request.md')
      writeFileSync(file, 'file contents')
      const parsed = parseArgs(defineArgs(runArgSpec))([
        ...(mode === 'file'
          ? ['--file', file]
          : mode === 'path'
            ? [file]
            : ['inline prompt']),
        ...(mode === 'typed' ? ['--config', 'typed.toml'] : []),
        ...(mode === 'base' || mode === 'scope' ? ['--base', 'old'] : []),
        ...(mode === 'scope' ? ['--scope', 'new'] : []),
        '--run-id',
        'abc',
        '--resume',
        '--activities',
        'work',
        '--model',
        'work=test/x',
        '--commit',
        'false',
        '--stream',
        '--trust-level',
        'high',
        '--handoff',
        'docs',
        '--name',
        'label',
      ])
      if (parsed.status === 'error') throw new Error('invalid fixture')
      const ports = {
        repositoryRoot: mode === 'outside' ? undefined : f.root,
        env: mode === 'environment' ? { CRUST_CONFIG: 'environment.toml' } : {},
      }
      // when
      const result = runRequest(ports)(parsed.data)
      if (result.status === 'error')
        throw new Error(result.error.messages.join(', '))
      const actual = result.data
      // then
      expect(actual.prompt).toBe(
        mode === 'file'
          ? 'file contents'
          : mode === 'path'
            ? file
            : 'inline prompt',
      )
      expect(actual.config).toBe(
        mode === 'typed'
          ? 'typed.toml'
          : mode === 'outside'
            ? devNull
            : mode === 'environment'
              ? 'environment.toml'
              : 'pi-crust.toml',
      )
      expect(actual.base).toBe(
        mode === 'scope' ? 'new' : mode === 'base' ? 'old' : undefined,
      )
      expect(actual).toMatchObject({
        runId: 'abc',
        resume: true,
        activities: 'work',
        lifecycle: undefined,
        models: 'work=test/x',
        commit: 'false',
        stream: true,
        trustLevel: 'high',
        handoff: 'docs',
        name: 'label',
      })
    },
  )
for (const invalid of [false, true])
  test(
    [
      `given a planned request invalid=${invalid}`,
      'when planned',
      'it should invoke the runner or return its configuration diagnostic',
    ].join(', '),
    async () => {
      // given
      using f = configurationFixture()
      const parsed = parseArgs(defineArgs(runArgSpec))([
        'request',
        '--config',
        f.config,
        ...(invalid ? ['--lifecycle', 'absent'] : ['--activities', 'work']),
      ])
      if (parsed.status === 'error') throw new Error('fixture')
      const result = runRequest(f.ports)(parsed.data)
      if (result.status === 'error') throw new Error('fixture')
      const request = result.data
      let calls: unknown[] = []
      let warned: readonly string[] = []
      // when
      const actual = await runPlanned({
        runWorkflow: (...args) => {
          calls = [...calls, args]
          return Promise.resolve(7)
        },
        warn: (line) => {
          warned = [...warned, line]
        },
      })(request)
      // then
      expect(actual).toBe(invalid ? 2 : 7)
      expect(calls).toHaveLength(invalid ? 0 : 1)
      if (invalid) {
        expect(warned).toHaveLength(1)
        expect(warned[0]).toContain('unknown lifecycle')
      } else expect((calls[0] as readonly unknown[])[0]).toBe(request)
    },
  )

for (const scenario of [
  { argv: [], error: 'a request or an import is required' },
  { argv: ['words', '--file', 'missing.md'], error: 'not both' },
  { argv: ['--file', '/no-such-request-file'], error: 'cannot read --file' },
  { argv: ['--import', 'no.txt'], error: 'Accepted forms:' },
  { argv: ['--import', '0000beef'], error: 'no run has that id' },
  {
    argv: ['--resume', '--import', 'deadbeef', '--import', 'cafebabe'],
    error: 'names two earlier runs',
  },
  { argv: ['--import', '#212', '--import', 'review.md'], error: '' },
  {
    argv: ['--resume', '--import', 'deadbeef', '--import', 'deadbeef'],
    error: '',
  },
]) {
  test(
    [
      'given optional text and imports',
      `when resolving ${scenario.argv.join(' ')}`,
      'it should validate before a workflow starts',
    ].join(', '),
    () => {
      // given
      using f = configurationFixture()
      const parsed = parseArgs(defineArgs(runArgSpec))([
        ...scenario.argv,
        '--config',
        f.config,
      ])
      if (parsed.status === 'error') throw new Error('fixture')
      // when
      const actual = runRequest({
        ...f.ports,
        env: {
          CRUST_DATA_DIR: join(f.root, 'data'),
          CRUST_DB: join(f.root, 'crust.db'),
        },
      })(parsed.data)
      // then
      if (scenario.error === '') {
        expect(actual.status).toBe('ok')
        if (actual.status === 'ok') {
          expect(actual.data.prompt).toBe('')
          expect(actual.data.imports).toHaveLength(2)
        }
      } else {
        expect(actual.status).toBe('error')
        if (actual.status === 'error')
          expect(actual.error.messages.join(' ')).toContain(scenario.error)
      }
    },
  )
}
