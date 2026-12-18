import { expect, test } from 'bun:test'
import type { TRoundRecord } from './dispute-ledger'
import { renderReport } from './dispute-report'

test(
  [
    'given two review rounds that blocked on findings neither side settled',
    'when rendering the escalation report',
    'it should show for each open finding, in every round that raised it, what the reviewer cited and what the builder answered, including a side that gave nothing',
  ].join(', '),
  () => {
    // given
    const repeated = 'the handler is unguarded'
    const added = 'the retry has no bound'
    const settled = 'the request is not validated'
    const firstEvidence = 'src/handler.ts:12'
    const secondEvidence = 'src/handler.ts:24'
    const dispute = 'src/router.ts:8 guards the handler'
    const rounds: readonly TRoundRecord[] = [
      {
        round: 1,
        blocking: [repeated, settled],
        evidence: { [repeated]: firstEvidence },
        disputes: {},
        changed: 0,
      },
      {
        round: 2,
        blocking: [repeated, added],
        evidence: { [repeated]: secondEvidence },
        disputes: { [repeated]: dispute },
        changed: 0,
      },
    ]

    // when
    const report = renderReport(rounds, [repeated, added])

    // then
    const findingSections = report
      .split(/^## /m)
      .filter(
        (section) =>
          section.startsWith(`${repeated}\n`) ||
          section.startsWith(`${added}\n`),
      )
    expect(findingSections).toHaveLength(2)
    const repeatedSection = findingSections.find((section) =>
      section.startsWith(`${repeated}\n`),
    )
    const addedSection = findingSections.find((section) =>
      section.startsWith(`${added}\n`),
    )
    expect(
      repeatedSection?.split('\n').filter((line) => line.startsWith('- ')),
    ).toEqual([
      `- round 1 — reviewer: ${firstEvidence}`,
      expect.stringMatching(/^- round 1 — builder: \(.+\)$/),
      `- round 2 — reviewer: ${secondEvidence}`,
      `- round 2 — builder: ${dispute}`,
    ])
    expect(
      addedSection?.split('\n').filter((line) => line.startsWith('- ')),
    ).toEqual([
      expect.stringMatching(/^- round 2 — reviewer: \(.+\)$/),
      expect.stringMatching(/^- round 2 — builder: \(.+\)$/),
    ])
    expect(report).not.toContain(`## ${settled}\n`)
  },
)

test(
  [
    'given review rounds and no finding marked unmoved',
    'when rendering the escalation report',
    'it should report the findings the last round blocked on',
  ].join(', '),
  () => {
    // given
    const earlier = 'the handler is unguarded'
    const current = ['the retry has no bound', 'the request is not validated']
    const rounds: readonly TRoundRecord[] = [
      {
        round: 1,
        blocking: [earlier],
        evidence: {},
        disputes: {},
        changed: 0,
      },
      {
        round: 2,
        blocking: current,
        evidence: {},
        disputes: {},
        changed: 0,
      },
    ]

    // when
    const report = renderReport(rounds, [])

    // then
    expect(report).not.toContain(`## ${earlier}\n`)
    for (const finding of current) {
      expect(report).toContain(`## ${finding}\n`)
    }
  },
)

test(
  [
    'given one round that recorded its reviewers and one that did not',
    'when rendering the escalation report',
    'it should list each recorded reviewer with what it blocked on, including a reviewer that blocked on nothing, and mark the round that recorded none',
  ].join(', '),
  () => {
    // given
    const finding = 'the handler is unguarded'
    const rounds: readonly TRoundRecord[] = [
      {
        round: 3,
        blocking: [finding],
        evidence: {},
        disputes: {},
        changed: 0,
        reviewers: { readiness: [finding], comprehension: [] },
      },
      {
        round: 4,
        blocking: [],
        evidence: {},
        disputes: {},
        changed: 0,
      },
    ]

    // when
    const report = renderReport(rounds, [])

    // then
    const sections = report.split(/^## /m).slice(1)
    expect(sections).toHaveLength(2)
    expect(sections[0]).toContain('Round 3 reviewers\n')
    expect(
      sections[0]?.split('\n').filter((line) => line.startsWith('- ')),
    ).toEqual([
      `- readiness: ${finding}`,
      expect.stringMatching(/^- comprehension: \(.+\)$/),
    ])
    expect(sections[1]).toMatch(/^Round 4 reviewers\n\n\(.+\)/)
    expect(sections[1]).not.toContain('- ')
  },
)
