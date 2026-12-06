import { z } from 'zod'
import {
  RESUME_FLAG,
  RESUME_SHORT,
  RUN_ID_FLAG,
  RUN_ID_SHORT,
} from '../../domains/runs/src/use-cases/invocation'
import { RUN_NAME_MAX } from '../../domains/runs/src/use-cases/run-label'
import type { TArgSpecs, TArgs } from './arg-specs'
import { configArg, fileArg } from './shared-args'
export const REMOVED_FLAG_MESSAGE =
  '--steps was removed. Use --activities; a concurrent Stage is written a+b.'
export const runArgSpec = {
  prompt: {
    kind: 'positional',
    usage: '<request>',
    description: 'the request, as one quoted argument; or give --file',
    schema: z.string().optional(),
  },
  file: fileArg,
  imports: {
    kind: 'value',
    flag: '--import',
    repeatable: true,
    usage: '--import <source>',
    description:
      'earlier work: an issue, markdown document, run id or pi conversation (session id or .jsonl path); repeat for several sources',
    schema: z.array(z.string()).default([]),
  },
  config: configArg,
  runId: {
    kind: 'value',
    flag: RUN_ID_FLAG,
    short: RUN_ID_SHORT,
    usage: '--run-id <id>',
    description: 'an existing run to add to, instead of minting one',
    schema: z.string().optional(),
  },
  base: {
    kind: 'value',
    flag: '--base',
    usage: '--base <ref|range|path|glob>',
    description: 'the older name of --scope',
    schema: z.string().optional(),
  },
  scope: {
    kind: 'value',
    flag: '--scope',
    usage: '--scope <ref|range|path|glob>',
    description:
      'what the judging Activities judge (--base is the older name for the same flag)',
    schema: z.string().optional(),
  },
  activities: {
    kind: 'value',
    flag: '--activities',
    short: '-a',
    usage: '--activities a,b,c',
    description: '`,` ends a Stage, `a+b` runs two Activities at once',
    schema: z.string().optional(),
  },
  lifecycle: {
    kind: 'value',
    flag: '--lifecycle',
    short: '-l',
    usage: '--lifecycle <name>',
    description:
      'the Lifecycle to run; the lifecycles section above lists this repository\u2019s',
    schema: z.string().optional(),
  },
  models: {
    kind: 'value',
    flag: '--model',
    short: '-m',
    repeatable: true,
    usage: '--model <activity>=<model>@<thinking>,...',
    description:
      "change an activity's model, thinking level, or both, for this run only; give the flag once",
    schema: z
      .array(z.string())
      .max(
        1,
        '--model was given more than once — combine the entries into one comma-separated list, e.g. --model build=openai/gpt-5,test=@high',
      )
      .optional()
      .transform((values) => values?.[0]),
  },
  commit: {
    kind: 'value',
    flag: '--commit',
    short: '-c',
    usage: '--commit false',
    description:
      'land nothing. Only `false` is accepted \u2014 committing is declared per Activity. --commit false is rejected at startup for a Lifecycle ending in a terminal Activity that requires commits',
    schema: z
      .string()
      .superRefine((value, ctx) => {
        if (value !== 'false')
          ctx.addIssue({
            code: 'custom',
            message: `--commit takes only 'false' (got '${value}'). Committing is declared per Activity in crust.activities.toml; the flag can only take it away, never grant it.`,
          })
      })
      .optional(),
  },
  trustLevel: {
    kind: 'value',
    flag: '--trust-level',
    usage: '--trust-level <none|low|medium|high>',
    description:
      'how much it decides for itself before stopping for you. none: every question stops the run; low: every consequential question does; medium (default): only a question it cannot answer, or an action beyond this run; high: nothing does unless you asked it to',
    schema: z.string().optional(),
  },
  handoff: {
    kind: 'value',
    flag: '--handoff',
    usage: '--handoff <path>',
    description:
      'where this run\u2019s documents go; {session_id} (or {run_id}) expands to the run id',
    schema: z
      .string()
      .min(
        1,
        "--handoff takes a path (got ''). Drop the flag for the default directory.",
      )
      .optional(),
  },
  name: {
    kind: 'value',
    flag: '--name',
    short: '-n',
    usage: '--name <label>',
    description:
      'a label shown instead of the Lifecycle on the report, in `please`, and in the visualizer',
    schema: z
      .string()
      .superRefine((value, ctx) => {
        if (value.includes('\n'))
          ctx.addIssue({
            code: 'custom',
            message: '--name may not contain a newline',
          })
        if (value.length > RUN_NAME_MAX)
          ctx.addIssue({
            code: 'custom',
            message: `--name is ${value.length} characters; the limit is ${RUN_NAME_MAX}`,
          })
      })
      .optional(),
  },
  resume: {
    kind: 'switch',
    flag: RESUME_FLAG,
    short: RESUME_SHORT,
    usage: '--resume',
    description: 'continue that run where it stopped; pair it with --run-id',
    schema: z.boolean().default(false),
  },
  stream: {
    kind: 'switch',
    flag: '--stream',
    usage: '--stream',
    description:
      'echo each agent\u2019s thinking and prose to the terminal as it arrives',
    schema: z.boolean().default(false),
  },
  steps: {
    kind: 'value',
    flag: '--steps',
    hidden: true,
    valueOptional: true,
    usage: '--steps',
    description: 'removed; use --activities',
    schema: z
      .string()
      .refine(() => false, REMOVED_FLAG_MESSAGE)
      .optional(),
  },
} as const satisfies TArgSpecs
export type TRunArgs = TArgs<typeof runArgSpec>
