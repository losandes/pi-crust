import { z } from 'zod'
import type { TConsultMode } from '../../domains/handoff'
import { consultActivity, type TConsultPorts } from '../../domains/runs'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
import { activityArg, runIdArg } from '../_args/shared-args'

const META = {
  ask: {
    name: 'ask',
    group: 'steering a run',
    summary:
      'ask a finished activity a question — it still remembers the conversation',
    examples: [
      'crust ask 9d67c31f design "why did you choose a registry table?"',
    ],
    env: [],
    repository: true,
  } as const,
  amend: {
    name: 'amend',
    group: 'steering a run',
    summary: 'have a finished activity revise its own document',
    examples: ['crust amend 9d67c31f design "shorten section 3"'],
    env: [],
    repository: true,
  } as const,
}
export const consultCommand =
  (mode: TConsultMode) =>
  (deps: Readonly<{ invoke: TConsultPorts['invoke'] }>) =>
    defineCommand({
      ...META[mode],
      args: defineArgs({
        runId: runIdArg,
        activity: activityArg,
        question: {
          kind: 'positional',
          variadic: true,
          usage: '"question"',
          description: 'the words to send to the Activity',
          schema: z.string().trim().min(1),
        },
      }),
      handler: (ports) => (args) =>
        consultActivity({
          ...deps,
          env: ports.env,
          cwd: ports.cwd,
          say: ports.say,
        })({ ...args, mode }),
    })
