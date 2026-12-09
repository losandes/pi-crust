import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { writeText } from '../../../../lib/system'
import {
  lastAgentRound,
  personRound,
  readLedger,
  roundRecord,
  writeLedger,
} from '../../../gates'
import { attemptLedger } from './attempts'
import {
  contextFor,
  gateFixture,
  portsFor,
  review,
  work,
} from './human-gate-fixture.test'
import { runReviseLoop } from './revise-loop'

for (const outcome of ['approved', 'deadlocked', 'exhausted', 'other'] as const)
  test(
    [
      'given a persisted review ledger',
      `when a person rejects and reviews settle ${outcome}`,
      'it should owe one revision, preserve attribution and compare agent rounds',
    ].join(', '),
    async () => {
      // given
      using f = gateFixture({ attempts: 1 })
      const { run } = f
      const approved = review({ approved: true, blocking: [], findings: [] })
      const initial = roundRecord({
        round: 1,
        reviews: [review()],
        reviewers: ['review'],
        revise: work({
          disputes: [
            {
              finding: 'Use the authorised retention window',
              evidence: 'src/work.ts:1',
              reason: 'already fixed',
            },
          ],
        }),
      })
      writeLedger(run, [initial])
      const text = 'Repair the retry'
      const correction = {
        kind: 'acceptance' as const,
        activity: outcome === 'other' ? 'revise-other' : 'revise',
        text,
        from: 'alice',
        at: 'now',
      }
      const path = join(run.contextHandoffDir, 'fix.ts')
      writeText(path, 'fixed\n')
      const { ports, requests } = portsFor((model) =>
        model === 'fixture/review'
          ? outcome === 'approved'
            ? approved
            : review()
          : outcome === 'exhausted'
            ? work({ changed_files: [path] })
            : work({
                disputes: [
                  {
                    finding: text,
                    evidence: 'src/work.ts:1',
                    reason: 'already fixed',
                  },
                  {
                    finding: 'Use the authorised retention window',
                    evidence: 'src/work.ts:1',
                    reason: 'already fixed',
                  },
                ],
              }),
      )
      const params = {
        names: ['build', 'review'],
        options: { committing: false },
        ctx: {
          ...contextFor(run),
          upstream: [
            {
              activity: 'review',
              envelope: outcome === 'other' ? approved : review(),
            },
          ],
          outcomes: [{ activity: 'review', accepted: outcome === 'other' }],
        },
        fallbackReason: 'not accepted',
        agentPorts: ports,
        rejection: correction,
      }
      // when
      const result = await runReviseLoop(run, {
        ...params,
        ledger: attemptLedger(),
      })
      const records = readLedger(run)
      // then
      expect(result.outcome).toBe(outcome === 'other' ? 'approved' : outcome)
      expect(
        records.filter((record) => record.person !== undefined),
      ).toHaveLength(outcome === 'other' ? 0 : 1)
      if (outcome === 'other') expect(requests()).toHaveLength(0)
      else {
        const prompt = requests()[0]?.prompt ?? ''
        expect(prompt).toContain(
          `## Blocking findings from review\n\nThe review of your work raised these blocking findings:\n\n- ${text}`,
        )
        expect(lastAgentRound(records)?.person).toBeUndefined()
        const again = await runReviseLoop(run, {
          ...params,
          ledger: attemptLedger(['build']),
        })
        expect(
          readLedger(run).filter((record) => record.person !== undefined),
        ).toHaveLength(1)
        expect(again.outcome).toBe('exhausted')
      }
      expect(result.revises).toEqual(
        outcome === 'deadlocked' || outcome === 'exhausted'
          ? { activity: 'build', run: 'revise', reviews: ['review'] }
          : undefined,
      )
    },
  )

test(
  [
    'given approved replayed reviews and an owed person round',
    'when the loop resumes without a rejection parameter',
    'it should still answer the persisted person findings before settling approved',
  ].join(', '),
  async () => {
    // given
    using f = gateFixture()
    const { run } = f
    const text = 'Repair the retry'
    writeLedger(run, [
      roundRecord({ round: 1, reviews: [], revise: undefined }),
      personRound({ round: 2, text, from: 'alice', at: 'now' }),
    ])
    const approved = review({ approved: true, blocking: [], findings: [] })
    const { ports, requests } = portsFor((model) =>
      model === 'fixture/review'
        ? approved
        : work({
            disputes: [
              {
                finding: text,
                evidence: 'src/work.ts:1',
                reason: 'fixed already',
              },
            ],
          }),
    )
    // when
    const actual = await runReviseLoop(run, {
      names: ['build', 'review'],
      options: { committing: false },
      fallbackReason: '',
      ctx: {
        ...contextFor(run),
        upstream: [{ activity: 'review', envelope: approved }],
        outcomes: [{ activity: 'review', accepted: true }],
      },
      agentPorts: ports,
    })
    // then
    expect(actual.outcome).toBe('approved')
    expect(requests().map((request) => request.model)).toEqual([
      'fixture/build',
      'fixture/review',
    ])
    expect(requests()[0]?.prompt).toContain(text)
    expect(actual).not.toHaveProperty('revises')
  },
)
