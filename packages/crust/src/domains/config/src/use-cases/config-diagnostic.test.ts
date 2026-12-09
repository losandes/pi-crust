import { expect, test } from 'bun:test'
import { configDiagnostic } from './config-diagnostic'

for (const [cause, expected] of [
  [
    { kind: 'malformed', path: '/x', line: 2, column: 3 },
    '/x: invalid TOML at line 2, column 3',
  ],
  [
    { kind: 'unreadable', path: '/x', code: 'EACCES' },
    '/x: cannot be read (EACCES)',
  ],
  [{ kind: 'missing', path: '/x' }, '/x: configuration file not found'],
  [
    { kind: 'invalid-settings', keys: ['defaults.protected.read', 'poll_ms'] },
    'the merged configuration rejects: defaults.protected.read, poll_ms; run crust config for the reason',
  ],
  [
    undefined,
    'the effective configuration cannot be loaded; run crust config for the reason',
  ],
] as const) {
  test(
    [
      'given @SC6 a diagnostic cause',
      `when formatting ${cause?.kind ?? 'unknown'}`,
      'it should use only the fixed template',
    ].join(', '),
    () => {
      // given
      const error = new Error('SECRET_MARKER', { cause })
      // when
      const actual = configDiagnostic(error)
      // then
      expect(actual).toBe(expected)
      expect(actual).not.toContain('SECRET_MARKER')
    },
  )
}
