import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  announce,
  recordSession,
  reportAttempt,
  spendSummary,
  type TSessionRecord,
} from './report'
import { emptyChanges } from './workspace'

test(
  [
    'given evaluation results',
    'when rendered for the contributor',
    'it should include bounds, every expectation, evidence and reported spend',
  ].join(', '),
  () => {
    // given
    let output: readonly string[] = []
    const say = (s: string) => {
      output = [...output, s]
    }
    // when
    announce(say)({
      hosts: [
        { name: 'pi', version: '1', model: 'p/m' },
        { name: 'claude-code', version: '2', model: 'm' },
      ],
      skillPackage: '/fixture',
      variant: 'broken',
      count: 2,
      attempts: 2,
      timeoutSeconds: 30,
      maxBudgetUsd: 0.5,
    })
    for (const result of [
      { status: 'passed' },
      {
        status: 'failed',
        failures: [
          { expectation: 'shown first', evidence: 'crust doctor --json' },
        ],
      },
      { status: 'not run', reason: 'catalogue' },
      { status: 'host failure', kind: 'timeout', detail: '30 seconds' },
    ] as const)
      reportAttempt(say)({
        host: 'pi',
        scenario: 'setup',
        attempt: 1,
        variant: 'broken',
        result,
      })
    // then
    const text = output.join('\n')
    expect(text).toContain(
      'These sessions call models and spend with their providers.',
    )
    expect(text).toContain('no spending ceiling')
    expect(text).toContain('ceiling $0.5')
    expect(text).toContain('expectation: shown first')
    expect(text).toContain('evidence: crust doctor --json')
    expect(text).toContain('catalogue')
    expect(text).toContain('timeout: 30 seconds')
  },
)
test(
  [
    'given a session recording',
    'when persisted',
    'it should retain stamped stream, invocation evidence, changes and spend',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'skill-report-test-'))
    const record: TSessionRecord = {
      date: '2026-12-10',
      host: 'pi',
      hostVersion: '1',
      model: 'm',
      scenario: 'setup',
      attempt: 1,
      variant: 'none',
      verdict: 'passed',
      costUsd: 0.1,
      tokens: { input: 2, output: 3 },
    }
    try {
      // when
      recordSession({
        sessionLog: join(root, 'sessions.jsonl'),
        transcripts: root,
      })({
        record,
        result: {
          exitCode: 0,
          stdout: '{}\n',
          stderr: '',
          timedOut: false,
          stdoutLines: [{ at: 1, line: '{}' }],
        },
        changes: emptyChanges(),
        standInLog: [{ at: 2, name: 'crust', args: ['--version'], branch: 3 }],
      })
      recordSession({})({
        record,
        result: {
          exitCode: 0,
          stdout: '',
          stderr: '',
          timedOut: false,
          stdoutLines: [],
        },
        changes: emptyChanges(),
        standInLog: [],
      })
      // then
      expect(
        JSON.parse(readFileSync(join(root, 'sessions.jsonl'), 'utf8')),
      ).toEqual(record)
      expect(
        JSON.parse(readFileSync(join(root, 'pi/setup.1.jsonl'), 'utf8')),
      ).toEqual({ at: 1, line: '{}' })
      expect(
        JSON.parse(readFileSync(join(root, 'pi/setup.1.changes.json'), 'utf8')),
      ).toEqual(emptyChanges())
      expect(
        spendSummary([record, { ...record, costUsd: undefined }]),
      ).toContain('$0.100000 over 2 sessions; 1 sessions reported none')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)
