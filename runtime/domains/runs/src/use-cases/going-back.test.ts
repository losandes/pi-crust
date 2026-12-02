import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crustConfigSchema } from '../../../../lib/contracts'
import { runWithTracer } from '../../../../testing/fake-activity'
import {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from '../../../../testing/terminal-capture'
import { attemptLedger, FIRST_ATTEMPT } from './attempts'
import { recordNoReturn, recordReturn } from './going-back'

for (const outcome of ['return', 'exhausted', 'refused'] as const) {
  for (const withRefusal of [false, true]) {
    test(
      [
        `given a ${outcome} with refusal ${withRefusal}`,
        'when recording going back',
        'it should preserve the payload and print the matching explanation',
      ].join(', '),
      () => {
        // given
        silenceTerminal()
        const dir = mkdtempSync(join(tmpdir(), 'crust-going-back-'))
        const run = runWithTracer(
          dir,
          crustConfigSchema.parse({
            defaults: { data_dir: join(dir, 'runtime') },
            observability: {},
            agents: [],
          }),
        )
        const ledger = attemptLedger()
        ledger.spend('plan', FIRST_ATTEMPT)
        const refusal = withRefusal
          ? ledger.refusal('plan', 1, 'another lap')
          : undefined
        const reason = refusal?.account ?? 'cannot go back'
        try {
          // when
          if (outcome === 'return')
            recordReturn(run)({
              kind: 'chosen',
              from: 'build',
              to: 'plan',
              instance: 'plan',
              because: 'new evidence',
            })
          else
            recordNoReturn(run)({
              outcome,
              kind: 'failed-check',
              from: 'tasks:deliver',
              reason,
              refusal,
            })

          // then
          const event = run.tracer.eventsNamed(
            run.runId,
            outcome === 'return' ? 'regression' : `regression_${outcome}`,
          )[0]
          expect(event).toEqual(
            outcome === 'return'
              ? {
                  kind: 'chosen',
                  from: 'build',
                  to: 'plan',
                  instance: 'plan',
                  because: 'new evidence',
                }
              : {
                  kind: 'failed-check',
                  from: 'tasks:deliver',
                  reason,
                  ...(refusal === undefined
                    ? {}
                    : {
                        instance: 'plan',
                        attempts: 1,
                        spent: [FIRST_ATTEMPT],
                      }),
                },
          )
          if (outcome !== 'return' && !withRefusal)
            expect(event?.attempts).toBeUndefined()
          expect(terminalOutput()).toContain(
            outcome === 'return'
              ? 'build sent the run back to plan: new evidence'
              : (outcome === 'refused'
                  ? `regression refused: ${reason}`
                  : reason
                ).replace(/\s+/g, ' '),
          )
        } finally {
          run.tracer.close()
          rmSync(dir, { recursive: true, force: true })
          restoreTerminal()
        }
      },
    )
  }
}
