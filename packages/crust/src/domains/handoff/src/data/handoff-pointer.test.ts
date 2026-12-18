import { expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defaultHandoffDir } from '../use-cases/handoff-location'
import {
  handoffDirFor,
  recordedHandoffDir,
  writeHandoffPointer,
} from './handoff-pointer'

const scratch = (): string =>
  mkdtempSync(join(tmpdir(), 'crust-handoff-pointer-'))

test(
  [
    'given data/handoff-pointer::recordedHandoffDir',
    'when no pointer was ever written',
    'it should say so rather than invent a path',
  ].join(', '),
  () => {
    // given
    const dataDir = scratch()
    const sessionDir = join(dataDir, 'sessions', 'never-started')

    // when
    // then
    expect(recordedHandoffDir(sessionDir)).toBeUndefined()
  },
)

test(
  [
    'given data/handoff-pointer::handoffDirFor',
    'when no pointer exists for the run',
    'it should fall back to the default handoff directory inside the run directory',
  ].join(', '),
  () => {
    // given
    const dataDir = scratch()

    // when
    const actual = handoffDirFor(join(dataDir, 'sessions', 'a1b2c3d4'))

    // then
    // then
    expect(actual).toEqual(
      defaultHandoffDir(join(dataDir, 'sessions', 'a1b2c3d4')),
    )
  },
)

test(
  [
    'given data/handoff-pointer::handoffDirFor',
    'when a pointer was recorded for the run',
    'it should resolve to the recorded directory instead of the default',
  ].join(', '),
  () => {
    // given
    const dataDir = scratch()
    const runId = 'a1b2c3d4'
    const relocated = join(dataDir, '..', 'specs', runId)
    writeHandoffPointer(join(dataDir, 'sessions', runId), relocated)

    // when
    const actual = handoffDirFor(join(dataDir, 'sessions', runId))

    // then
    // then
    expect(actual).toEqual(relocated)
  },
)
