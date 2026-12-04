import { expect, test } from 'bun:test'
import { z } from 'zod'
import { defineArgs } from './arg-specs'

test(
  [
    'given argument schemas and descriptions',
    'when defined together',
    'it should retain the spec and validate the described object',
  ].join(', '),
  () => {
    // given
    const spec = {
      text: {
        kind: 'positional',
        usage: '<text>',
        description: 'the input text',
        schema: z.string().min(1),
      },
      enabled: {
        kind: 'switch',
        flag: '--enabled',
        usage: '--enabled',
        description: 'enable processing',
        schema: z.boolean().default(false),
      },
    } as const
    // when
    const args = defineArgs(spec)
    const parsed = args.schema.safeParse({ text: 'hello' })
    // then
    expect(args.spec).toBe(spec)
    expect(args.schema.shape.text.description).toBe('the input text')
    expect(args.schema.shape.enabled.description).toBe('enable processing')
    expect(parsed.success && parsed.data).toEqual({
      text: 'hello',
      enabled: false,
    })
    expect(args.schema.safeParse({ text: '' }).success).toBe(false)
    expect(
      args.schema.safeParse({ text: 'hello', enabled: 'true' }).success,
    ).toBe(false)
  },
)
