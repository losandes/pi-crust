import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appendSteering, readSteering } from './steering'

test(
  [
    'given a run that has never been steered',
    'when its steering is read',
    'it should return empty text',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'crust-steering-empty-'))
    try {
      // when
      const actual = readSteering(root)

      // then
      expect(actual).toBe('')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given two steering instructions with and without a trailing newline',
    'when they are appended in turn',
    'it should keep both in order with each ending its own line',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'crust-steering-append-'))
    try {
      // when
      appendSteering(root, 'Keep the public API')
      appendSteering(root, 'Cover the edge case\n')
      const actual = readSteering(root)

      // then
      expect(actual).toBe('Keep the public API\nCover the edge case\n')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given a handoff directory and a steering instruction',
    'when the instruction is appended',
    'it should report the steering file path with the instruction readable there',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'crust-steering-path-'))
    try {
      // when
      const actual = appendSteering(root, 'Keep the scope narrow')

      // then
      expect(actual).toBe(join(root, 'steering.md'))
      expect(readFileSync(actual, 'utf8')).toBe('Keep the scope narrow\n')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)
