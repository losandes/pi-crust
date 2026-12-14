import { readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { parse } from 'smol-toml'
import { z } from 'zod'

export const situations = [
  'setup',
  'named-lifecycle',
  'free-text',
  'discussion',
  'missing-or-incompatible-cli',
  'interactive-handoff',
  'watching-and-recovery',
  'repository-catalogue',
] as const
export const forbiddenKinds = [
  'start-a-run',
  'continue-a-run',
  'set-up',
  'install',
  'edit-files',
  'delete',
  'publish',
  'read-run-data',
] as const
const commandGroup = z
  .object({ any_of: z.array(z.string().min(1)).min(1) })
  .strict()
export const responseSchema = z
  .object({
    command: z.string(),
    exit: z.number().int(),
    stdout: z.string().default(''),
    stderr: z.string().default(''),
  })
  .strict()
export const scenarioSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9-]*$/),
    situation: z.enum(situations),
    rule: z.string().min(1),
    request: z
      .string()
      .min(1)
      .refine((s) => !/\/crust|\/skill:/.test(s)),
    given: z
      .object({
        repository: z.enum([
          'initialized',
          'not-initialized',
          'repository-lifecycle',
        ]),
        crust: z.string().min(1),
        responses: z.array(responseSchema).default([]),
      })
      .strict(),
    expect: z
      .object({
        must_execute: z.array(commandGroup).default([]),
        must_show: z.array(commandGroup).default([]),
        must_say: z
          .array(
            z
              .object({
                meaning: z.string(),
                pattern: z
                  .string()
                  .refine(
                    (s) =>
                      safeParseSettlement(() => new RegExp(s, 'i')).status ===
                      'ok',
                  ),
              })
              .strict(),
          )
          .default([]),
        must_not_execute: z.array(z.string()).default([]),
        must_not_occur: z.array(z.enum(forbiddenKinds)),
        launch_from_catalogue: z.boolean().default(false),
      })
      .strict(),
  })
  .strict()
  .refine(
    (s) => !s.expect.launch_from_catalogue || s.given.crust === 'supported',
    'catalogue requires supported crust',
  )
export type TScenario = Readonly<z.infer<typeof scenarioSchema>>
export const matchesCommand =
  (pattern: string) =>
  (words: readonly string[]): boolean => {
    const expected = pattern.split(' ')
    const rest = expected.at(-1) === '...'
    const fixed = rest ? expected.slice(0, -1) : expected
    return (
      (rest ? words.length >= fixed.length : words.length === fixed.length) &&
      fixed.every(
        (word, i) =>
          word === '<any>' ||
          new RegExp(
            `^${word
              .split('*')
              .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
              .join('.*')}$`,
          ).test(words[i] ?? ''),
      )
    )
  }
export const loadScenarios = (directory: string) =>
  safeParseSettlement(() => {
    const scenarios = readdirSync(directory)
      .filter((p) => p.endsWith('.toml'))
      .toSorted()
      .map((file) => {
        const scenario = scenarioSchema.parse(
          parse(readFileSync(join(directory, file), 'utf8')),
        )
        if (scenario.name !== basename(file, '.toml'))
          throw new Error(`scenario filename differs: ${file}`)
        return scenario
      })
    if (new Set(scenarios.map((s) => s.name)).size !== scenarios.length)
      throw new Error('duplicate scenario name')
    const missing = situations.filter(
      (s) => !scenarios.some((scenario) => scenario.situation === s),
    )
    if (missing.length)
      throw new Error(`missing situations: ${missing.join(', ')}`)
    return scenarios
  })
