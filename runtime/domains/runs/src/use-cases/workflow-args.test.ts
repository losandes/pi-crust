import { expect, test } from 'bun:test'
import { workflowArgs } from './workflow-args'

test(
  [
    'given inline and substituted prompts',
    'when making workflow arguments',
    'it should preserve only the substituted prompt path',
  ].join(', '),
  () => {
    // given
    const args = { prompt: 'request.md' } as Parameters<typeof workflowArgs>[0]
    // when
    const inline = workflowArgs(args, 'request.md')
    const file = workflowArgs(args, 'file contents')
    // then
    expect(inline.promptPath).toBeUndefined()
    expect(file.promptPath).toBe('request.md')
    expect(file.prompt).toBe('file contents')
  },
)

test(
  [
    'given a parsed request',
    'when its prompt resolves to file content',
    'it should retain all other fields',
  ].join(', '),
  () => {
    // given
    const args = {
      prompt: 'build it',
      config: 'cfg.toml',
      runId: undefined,
      base: undefined,
      resume: false,
      activities: undefined,
      lifecycle: undefined,
      models: undefined,
      approveAfter: undefined,
      commit: undefined,
      stream: false,
      trustLevel: undefined,
      handoff: undefined,
      name: undefined,
    }
    // when
    const actual = workflowArgs(args, 'the resolved prompt text')
    // then
    expect(actual).toEqual({
      ...args,
      prompt: 'the resolved prompt text',
      promptPath: args.prompt,
    })
  },
)
