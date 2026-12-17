import { expect, test } from 'bun:test'
import { modelIcon, modelName } from './models'

for (const [input, expected] of [
  ['claude-opus-4', '/models/claude.png'],
  ['google/gemini-2.5-pro', '/models/gemini.png'],
  ['moonshot-v1', '/models/kimi.png'],
  ['openai/gpt-5', '/models/openai.png'],
  ['zai/glm-4.6', '/models/zai.png'],
] as const) {
  test(
    [
      `given the known model ${input}`,
      'when choosing its icon',
      'it should use the provider icon URL',
    ].join(', '),
    () => {
      // given
      // when
      const actual = modelIcon(input)
      // then
      expect(actual).toBe(expected)
    },
  )
}

for (const [input, expected] of [
  ['Anthropic/SONNET-4', '/models/claude.png'],
] as const) {
  test(
    [
      `given the mixed-case model ${input}`,
      'when choosing its icon',
      'it should ignore letter case',
    ].join(', '),
    () => {
      // given
      // when
      const actual = modelIcon(input)
      // then
      expect(actual).toBe(expected)
    },
  )
}

for (const [input, expected] of [
  ['claude-via-openai', '/models/claude.png'],
] as const) {
  test(
    [
      `given the model ${input} matching two providers`,
      'when choosing its icon',
      'it should use the first matching provider',
    ].join(', '),
    () => {
      // given
      // when
      const actual = modelIcon(input)
      // then
      expect(actual).toBe(expected)
    },
  )
}

for (const input of ['llama-3.1', null, undefined, '']) {
  test(
    [
      `given the unknown or absent model ${JSON.stringify(input)}`,
      'when choosing its icon',
      'it should return no icon',
    ].join(', '),
    () => {
      // given
      // when
      const actual = modelIcon(input)
      // then
      expect(actual).toBeNull()
    },
  )
}

for (const [input, expected] of [
  ['anthropic/claude-opus-4', 'claude-opus-4'],
  ['openrouter/openai/gpt-5', 'gpt-5'],
  ['openai/gpt-5/', 'gpt-5'],
  ['claude-opus-4', 'claude-opus-4'],
] as const) {
  test(
    [
      `given the model id ${input}`,
      'when formatting its name',
      'it should keep the last non-empty path segment',
    ].join(', '),
    () => {
      // given
      // when
      const actual = modelName(input)
      // then
      expect(actual).toBe(expected)
    },
  )
}

for (const input of ['/']) {
  test(
    [
      `given the model id ${input} without a non-empty segment`,
      'when formatting its name',
      'it should return the id unchanged',
    ].join(', '),
    () => {
      // given
      // when
      const actual = modelName(input)
      // then
      expect(actual).toBe(input)
    },
  )
}

for (const input of [null, undefined, '']) {
  test(
    [
      `given the absent model ${JSON.stringify(input)}`,
      'when formatting its name',
      'it should return the empty string',
    ].join(', '),
    () => {
      // given
      // when
      const actual = modelName(input)
      // then
      expect(actual).toBe('')
    },
  )
}
