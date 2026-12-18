import { expect, test } from 'bun:test'
import { join, resolve } from 'node:path'
import { isSharedHandoffDir, resolveHandoffDir } from './handoff-location'

test(
  [
    'given use-cases/handoff-location::resolveHandoffDir',
    'when no --handoff override was given',
    'it should resolve to context_handoff inside the run directory',
  ].join(', '),
  () => {
    // given
    const params = {
      repoRoot: '/repo',
      runDir: '.pi-crust/data/sessions/a1b2c3d4',
      runId: 'a1b2c3d4',
      override: undefined,
    }

    // when
    const actual = resolveHandoffDir(params)

    // then
    expect(actual).toEqual(
      resolve(
        join('.pi-crust/data', 'sessions', 'a1b2c3d4', 'context_handoff'),
      ),
    )
  },
)

for (const token of ['{session_id}', '{run_id}']) {
  test(
    [
      'given use-cases/handoff-location::resolveHandoffDir',
      `when the override contains ${token}`,
      'it should expand it to the run id',
    ].join(', '),
    () => {
      // given
      const params = {
        repoRoot: '/repo',
        runDir: '.pi-crust/data/sessions/a1b2c3d4',
        runId: 'a1b2c3d4',
        override: `specs/${token}`,
      }

      // when
      const actual = resolveHandoffDir(params)

      // then
      expect(actual).toEqual(resolve('/repo/specs/a1b2c3d4'))
    },
  )
}

test(
  [
    'given use-cases/handoff-location::resolveHandoffDir',
    'when a relative override has no token at all',
    'it should resolve against the repo root, not process.cwd() and not data_dir',
  ].join(', '),
  () => {
    // given
    // when
    const actual = resolveHandoffDir({
      repoRoot: '/repo',
      runDir: '.pi-crust/data/sessions/a1b2c3d4',
      runId: 'a1b2c3d4',
      override: 'specs/current',
    })

    // then
    expect(actual).toEqual(resolve('/repo/specs/current'))
  },
)

test(
  [
    'given use-cases/handoff-location::resolveHandoffDir',
    'when the override is absolute',
    'it should be used as given',
  ].join(', '),
  () => {
    // given
    // when
    const actual = resolveHandoffDir({
      repoRoot: '/repo',
      runDir: '.pi-crust/data/sessions/a1b2c3d4',
      runId: 'a1b2c3d4',
      override: '/elsewhere/specs/{session_id}',
    })

    // then
    expect(actual).toEqual(resolve('/elsewhere/specs/a1b2c3d4'))
  },
)

test(
  [
    'given use-cases/handoff-location::resolveHandoffDir',
    'when the override is an empty string',
    'it should throw rather than silently fall back to the default',
  ].join(', '),
  () => {
    // given
    // when
    // then
    expect(() =>
      resolveHandoffDir({
        repoRoot: '/repo',
        runDir: '.pi-crust/data/sessions/a1b2c3d4',
        runId: 'a1b2c3d4',
        override: '',
      }),
    ).toThrow()
  },
)

test(
  [
    'given use-cases/handoff-location::isSharedHandoffDir',
    'when the resolved path carries no run id',
    'it should say so, because another run pointed at it would share it',
  ].join(', '),
  () => {
    // given
    // when
    // then
    expect(isSharedHandoffDir(resolve('/repo/specs'), 'a1b2c3d4')).toBe(true)
  },
)

test(
  [
    'given use-cases/handoff-location::isSharedHandoffDir',
    "when the resolved path carries this run's id",
    "it should say the directory is this run's own",
  ].join(', '),
  () => {
    // given
    // when
    // then
    expect(
      isSharedHandoffDir(resolve('/repo/specs/a1b2c3d4'), 'a1b2c3d4'),
    ).toBe(false)
  },
)
