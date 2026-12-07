import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { contentDigest } from './content-digest'

test(
  [
    'given a file holding known bytes',
    'when computing its content digest',
    'it should return the hexadecimal SHA-256 of those bytes',
  ].join(', '),
  () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'crust-digest-'))
    try {
      const path = join(dir, 'bytes')
      const bytes = Buffer.from([0, 255, 10, 128, 1])
      writeFileSync(path, bytes)

      // when
      const actual = contentDigest(path)

      // then
      expect(actual).toBe(createHash('sha256').update(bytes).digest('hex'))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given a file holding one',
    'when rewriting its contents to two',
    'it should yield a different digest',
  ].join(', '),
  () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'crust-digest-'))
    try {
      const path = join(dir, 'file')
      writeFileSync(path, 'one')
      const before = contentDigest(path)

      // when
      writeFileSync(path, 'two')
      const after = contentDigest(path)

      // then
      expect(after).not.toBe(before)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given a missing path',
    'when computing its content digest',
    'it should return undefined without throwing',
  ].join(', '),
  () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'crust-digest-'))
    try {
      const path = join(dir, 'missing')

      // when
      const actual = contentDigest(path)

      // then
      expect(actual).toBeUndefined()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given a directory',
    'when computing its content digest',
    'it should return undefined without throwing',
  ].join(', '),
  () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'crust-digest-'))
    try {
      // when
      const actual = contentDigest(dir)

      // then
      expect(actual).toBeUndefined()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
