import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadScenarios, matchesCommand, scenarioSchema } from './scenario'

for (const [pattern, words, expected] of [
  ['crust ship <any>', ['crust', 'ship', 'two words'], true],
  [
    'npm install -g @polyn/pi-crust*',
    ['npm', 'install', '-g', '@polyn/pi-crust@^0.2.0'],
    true,
  ],
  ['crust ...', ['crust'], true],
  ['crust ...', ['crust', 'list'], true],
  ['crust list', ['crust', 'list', '--json'], false],
  ['crust list', ['crust'], false],
  ['crust <any>', ['other', 'list'], false],
] as const)
  test(
    [
      'given a command pattern',
      `when matching ${pattern} against ${words.join(' ')}`,
      `it should return ${expected}`,
    ].join(', '),
    () => {
      // given
      // when
      const result = matchesCommand(pattern)(words)
      // then
      expect(result).toBe(expected)
    },
  )
test(
  [
    'given the kept scenarios',
    'when loaded',
    'it should cover every situation and preserve the contract',
  ].join(', '),
  () => {
    // given
    // when
    const result = loadScenarios(join(import.meta.dirname, '../scenarios'))
    // then
    expect(result.status).toBe('ok')
    if (result.status !== 'ok') return
    expect(result.data).toHaveLength(10)
    expect(new Set(result.data.map((s) => s.situation)).size).toBe(8)
    expect(
      scenarioSchema.safeParse({
        ...result.data[0],
        given: { repository: 'initialized', crust: 'missing' },
        expect: { must_not_occur: [], launch_from_catalogue: true },
      }).success,
    ).toBe(false)
    expect(
      scenarioSchema.safeParse({ ...result.data[0], request: '/crust nope' })
        .success,
    ).toBe(false)
    expect(
      scenarioSchema.safeParse({
        ...result.data[0],
        expect: {
          must_not_occur: [],
          must_say: [{ meaning: 'x', pattern: '[' }],
        },
      }).success,
    ).toBe(false)
  },
)
for (const kind of ['empty', 'filename', 'syntax'] as const)
  test(
    [
      'given an invalid scenario directory',
      `when loading ${kind}`,
      'it should return an error',
    ].join(', '),
    () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'skill-scenarios-test-'))
      try {
        if (kind !== 'empty')
          writeFileSync(
            join(root, 'other.toml'),
            kind === 'syntax'
              ? 'bad = ['
              : readFileSync(
                  join(
                    import.meta.dirname,
                    '../scenarios/first-time-setup.toml',
                  ),
                ),
          )
        // when
        const result = loadScenarios(root)
        // then
        expect(result.status).toBe('error')
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
