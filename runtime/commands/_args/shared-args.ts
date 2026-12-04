import { z } from 'zod'
import type { TFlagArgSpec, TPositionalArgSpec } from './arg-specs'
export const runIdArg = {
  kind: 'positional',
  usage: '<run-id>',
  description: 'the run to act on',
  schema: z.string().min(1),
} as const satisfies TPositionalArgSpec
export const activityArg = {
  kind: 'positional',
  usage: '<activity>',
  description: 'the Activity to act on',
  schema: z.string().min(1),
} as const satisfies TPositionalArgSpec
export const detachArg = {
  kind: 'switch',
  flag: '--detach',
  usage: '--detach',
  description: 'run in the background instead of attaching to this terminal',
  schema: z.boolean().default(false),
} as const satisfies TFlagArgSpec
export const fileArg = {
  kind: 'value',
  flag: '--file',
  usage: '--file <path>',
  description: 'read the text from this file instead of the command line',
  schema: z.string().min(1).optional(),
} as const satisfies TFlagArgSpec
export const configArg = {
  kind: 'value',
  flag: '--config',
  usage: '--config <path>',
  description: 'pi-crust.toml to read; overrides CRUST_CONFIG',
  schema: z.string().optional(),
} as const satisfies TFlagArgSpec
export const dbArg = {
  kind: 'value',
  flag: '--db',
  usage: '--db <path>',
  description: 'crust.db to read; overrides CRUST_DB',
  schema: z.string().optional(),
} as const satisfies TFlagArgSpec
export const noteArg = {
  kind: 'value',
  flag: '--note',
  usage: '--note "..."',
  description: 'text for the decision',
  schema: z.string().optional(),
} as const satisfies TFlagArgSpec
