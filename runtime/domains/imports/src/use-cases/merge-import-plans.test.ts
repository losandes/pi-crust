import { expect, test } from 'bun:test'
import { importSourceSchema } from '../../../../lib/contracts'
import { activities, section } from '../import-fixture.test'
import { mergeImportPlans, type TPlannedSource } from './merge-import-plans'
import { planImport } from './plan-import'

const input = {
  repoRoot: '/work',
  handoffDir: '/work/handoff',
  exists: (_path: string) => false,
}
const text = (
  written: string,
  body: string,
  exists = input.exists,
): TPlannedSource => {
  const source = importSourceSchema.parse({
    kind: 'document',
    written,
    address: `/work/${written}`,
  })
  return {
    kind: 'text',
    source,
    plan: planImport({
      ...input,
      exists,
      source,
      body: { address: source.address, posted_at: '', text: body },
      comments: [],
      activities,
      chain: ['build'],
    }),
  }
}
const run: TPlannedSource = {
  kind: 'run',
  source: importSourceSchema.parse({
    kind: 'run',
    written: 'deadbeef',
    address: 'deadbeef',
    run_id: 'deadbeef',
  }),
  run: { run_id: 'deadbeef', files: ['steering.md'], carried: ['plan'] },
}
for (const mode of [
  'single',
  'distinct',
  'collision',
  'present',
  'unattributed',
  'run',
  'run-unattributed',
  'existing-unattributed',
] as const) {
  test(
    [
      'given planned import sources',
      `when merging ${mode}`,
      'it should preserve provenance and apply the collision and unattributed rules',
    ].join(', '),
    () => {
      // given
      const first = text('a.md', section('Identify', 'criteria'))
      const planned =
        mode === 'single'
          ? [first]
          : mode === 'collision'
            ? [first, text('b.md', section('Identify', 'other'))]
            : mode === 'present'
              ? [
                  text('a.md', section('Plan', 'a'), () => true),
                  text('b.md', section('Plan', 'b'), () => true),
                ]
              : mode === 'unattributed' || mode === 'existing-unattributed'
                ? [
                    text('a.md', `prefix\n${section('Identify', 'a')}`),
                    text('b.md', `prefix\n${section('Plan', 'b')}`),
                  ]
                : mode === 'run'
                  ? [first, run]
                  : mode === 'run-unattributed'
                    ? [
                        first,
                        {
                          ...run,
                          run: {
                            ...run.run,
                            files: ['imported-unattributed.md'],
                          },
                        },
                      ]
                    : [first, text('b.md', section('Plan', 'plan'))]
      // when
      const actual = mergeImportPlans({
        ...input,
        planned,
        exists: (path) =>
          mode === 'existing-unattributed' &&
          path.endsWith('imported-unattributed.md'),
      })
      // then
      if (mode === 'collision') {
        expect(actual.status).toBe('error')
        if (actual.status === 'error')
          expect(actual.error.message).toContain(
            'a.md and b.md would both write /work/handoff/identify.md',
          )
        return
      }
      expect(actual.status).toBe('ok')
      if (actual.status !== 'ok') return
      if (mode === 'single' && first.kind === 'text') {
        if (first.plan.record === undefined)
          throw new Error(
            'Expected the text fixture to produce an import record',
          )
        expect(actual.data.writes).toEqual(first.plan.writes)
        expect(actual.data.record).toEqual(first.plan.record)
      }
      if (mode === 'present')
        expect(
          actual.data.record.documents.map((document) => document.document),
        ).toEqual([
          ...new Set(
            actual.data.record.documents.map((document) => document.document),
          ),
        ])
      if (mode === 'unattributed') {
        expect(actual.data.writes).toHaveLength(3)
        expect(actual.data.writes.at(-1)?.content).toContain('/work/a.md')
        expect(actual.data.writes.at(-1)?.content).toContain('/work/b.md')
      }
      if (mode === 'run') {
        expect(actual.data.seeds).toEqual(['deadbeef'])
        expect(actual.data.record.documents.at(-1)).toMatchObject({
          source: 'deadbeef',
          address: 'deadbeef:steering.md',
          status: 'imported',
        })
        expect(actual.data.writes).toHaveLength(1)
      }
      if (mode === 'run-unattributed' || mode === 'existing-unattributed')
        expect(actual.data.record.unattributed_status).toBe('present')
      expect(actual.data.record.artifacts?.length).toBe(
        new Set(actual.data.record.artifacts).size,
      )
    },
  )
}
