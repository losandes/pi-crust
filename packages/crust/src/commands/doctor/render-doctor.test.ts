import { expect, test } from 'bun:test'
import type { TDoctorReport } from './inspect-setup'
import { renderDoctor } from './render-doctor'

for (const state of [
  'absent',
  'initialized',
  'invalid',
  'uninitialized',
] as const) {
  test(
    [
      'given @SC7 a doctor report',
      `when rendering ${state}`,
      'it should state all findings as plain text',
    ].join(', '),
    () => {
      // given
      const detected = state !== 'absent'
      const valid = state !== 'invalid'
      const report: TDoctorReport = {
        schema_version: 1,
        cli: { version: '9.9.9' },
        repository: {
          detected,
          initialized: state === 'initialized',
          ...(detected ? { root: '/repo' } : {}),
        },
        machine: { config_dir: '/machine', present: valid },
        config: {
          valid,
          ...(detected ? { path: '/repo/config.toml' } : {}),
          errors: valid ? [] : ['broken\nmore'],
          warnings: ['notice\ncontinued'],
        },
        trace: valid ? { db_path: '/data/crust.db' } : {},
      }
      // when
      const actual = renderDoctor(report)
      // then
      expect(actual).toBe(
        [
          'crust 9.9.9',
          `repository  ${detected ? `/repo (${state === 'initialized' ? 'initialized' : 'not initialized'})` : 'not detected'}`,
          `machine     /machine (${valid ? 'present' : 'missing'})`,
          `config      ${detected ? '/repo/config.toml' : 'no repository file selected'} (${valid ? 'valid' : 'invalid'})`,
          ...(valid ? [] : ['  error: broken\n    more']),
          '  warning: notice\n    continued',
          `trace       ${valid ? '/data/crust.db' : 'not resolved'}`,
        ].join('\n'),
      )
      expect(actual).not.toContain('\u001B')
    },
  )
}
