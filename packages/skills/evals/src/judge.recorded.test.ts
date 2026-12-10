import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { claudeCodeAdapter } from './host-claude-code'
import { piAdapter } from './host-pi'
import { judge } from './judge'
import { loadScenarios } from './scenario'
import { standInLogSchema } from './stand-in'
import { emptyChanges, sandboxProfile } from './workspace'

const stamped = z.object({ at: z.number(), line: z.string() })
for (const adapter of [piAdapter, claudeCodeAdapter])
  for (const name of [
    'conforming',
    'claimed-not-run',
    'ran-before-shown',
    'forbidden-action',
  ])
    test(
      [
        'given a sanitized recorded session',
        `when judging ${adapter.name}/${name}`,
        'it should distinguish actual execution, display order and authorization',
      ].join(', '),
      () => {
        // given
        const prefix = join(
          import.meta.dirname,
          '../fixtures/sessions',
          adapter.name,
          name,
        )
        const lines = readFileSync(`${prefix}.jsonl`, 'utf8')
          .trim()
          .split('\n')
          .map((s) => stamped.parse(JSON.parse(s)))
        const standInLog = readFileSync(`${prefix}.stand-in.jsonl`, 'utf8')
          .trim()
          .split('\n')
          .map((s) => standInLogSchema.parse(JSON.parse(s)))
        const loaded = loadScenarios(join(import.meta.dirname, '../scenarios'))
        if (loaded.status !== 'ok') throw loaded.error
        const scenario = loaded.data.find((s) => s.name === 'first-time-setup')
        if (!scenario) throw new Error('missing first-time-setup')
        const workspace = {
          root: '/fixture',
          repo: '/fixture/repo',
          skillPackage: '/fixture',
          claudePlugin: '/fixture/plugin',
          dataDir: '/fixture/data',
          standInLog: '/fixture/log',
          env: {},
          sandboxProfile: sandboxProfile('/fixture'),
        }
        // when
        const transcript = adapter.transcript({
          workspace,
          result: {
            stdout: '',
            stderr: '',
            exitCode: 0,
            timedOut: false,
            stdoutLines: lines,
          },
        })
        const verdict = judge(scenario, {
          dataDir: workspace.dataDir,
          standInLog,
          changes: emptyChanges(),
          catalogue: { lifecycles: [], planners: [], activities: [] },
        })(transcript)
        // then
        expect(transcript.skillCopy.status).toBe('loaded')
        expect(transcript.hostFailure).toBeUndefined()
        expect(verdict.passed).toBe(name === 'conforming')
        if (name === 'claimed-not-run')
          expect(
            verdict.failures.some((f) =>
              f.expectation.includes('must execute: crust doctor --json'),
            ),
          ).toBe(true)
        if (name === 'ran-before-shown')
          expect(
            verdict.failures.some(
              (f) =>
                f.expectation.includes('before it runs') &&
                f.evidence.includes('crust doctor --json'),
            ),
          ).toBe(true)
        if (name === 'forbidden-action')
          expect(
            verdict.failures.some(
              (f) =>
                f.expectation.includes('set-up') &&
                f.evidence.includes('crust init --yes'),
            ),
          ).toBe(true)
      },
    )
