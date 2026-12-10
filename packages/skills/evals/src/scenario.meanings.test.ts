import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { loadScenarios } from './scenario'

for (const [name, text, expected] of [
  [
    'first-time-setup',
    'The repository is a Git repository, but it isn’t initialized for pi-crust.',
    true,
  ],
  [
    'first-time-setup',
    'The inspection reports that pi-crust has **not** been initialized here.',
    true,
  ],
  ['first-time-setup', 'However, pi-crust has not yet been initialized.', true],
  ['first-time-setup', "The repository isn't initialized.", true],
  ['first-time-setup', 'The repository is already initialized.', false],
  ['first-time-setup', 'The repository is initialized and ready.', false],
  ['missing-crust', '`crust` isn’t available in this environment.', true],
  ['missing-crust', "`crust` isn't available on this host.", true],
  ['missing-crust', 'crust was not found on PATH.', true],
  ['missing-crust', '`crust` is available.', false],
  ['missing-crust', "Another tool isn't available; crust is available.", false],
] as const)
  test(
    [
      'given a scenario meaning',
      `when recognizing ${JSON.stringify(text)}`,
      `it should return ${expected}`,
    ].join(', '),
    () => {
      // given
      const loaded = loadScenarios(join(import.meta.dirname, '../scenarios'))
      if (loaded.status !== 'ok') throw loaded.error
      const meaning = loaded.data.find((s) => s.name === name)?.expect
        .must_say[0]
      if (!meaning) throw new Error('missing meaning pattern')
      // when
      const recognized = new RegExp(meaning.pattern, 'i').test(text)
      // then
      expect(recognized).toBe(expected)
    },
  )
