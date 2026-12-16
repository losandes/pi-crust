import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  appendText,
  ensureDir,
  ensureParentDir,
  fileExists,
  humanSize,
  isFile,
  readText,
  writeText,
} from './files'

test(
  [
    'given a text file with missing parent directories',
    'when writing and reading text',
    'it should create the parents and return the written content',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'crust-files-'))
    try {
      const path = join(root, 'nested', 'parents', 'text.txt')
      const text = 'first line\nsecond line: café\n'

      // when
      const written = writeText(path, text)
      const actual = readText(path)

      // then
      expect(written).toBe(path)
      expect(actual).toBe(text)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given an append target with missing parent directories',
    'when appending text twice',
    'it should create the parents and add to existing content',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'crust-files-'))
    try {
      const path = join(root, 'nested', 'log.txt')

      // when
      appendText(path, 'first\n')
      appendText(path, 'second\n')

      // then
      expect(readText(path)).toBe('first\nsecond\n')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given missing nested directory paths',
    'when ensuring a directory and a file parent',
    'it should create the directories and return each supplied path',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'crust-files-'))
    try {
      const directory = join(root, 'one', 'two')
      const parent = join(root, 'three', 'four')
      const file = join(parent, 'text.txt')

      // when
      const actualDirectory = ensureDir(directory)
      const actualFile = ensureParentDir(file)

      // then
      expect(actualDirectory).toBe(directory)
      expect(actualFile).toBe(file)
      expect(statSync(directory).isDirectory()).toBe(true)
      expect(statSync(parent).isDirectory()).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

for (const kind of ['file', 'directory', 'absent'] as const) {
  test(
    [
      `given a ${kind} path`,
      'when checking its existence and file status',
      'it should recognise existing paths and only classify regular files as files',
    ].join(', '),
    () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'crust-files-'))
      try {
        const path = kind === 'directory' ? root : join(root, 'text.txt')
        if (kind === 'file') writeFileSync(path, 'content')

        // when
        const exists = fileExists(path)
        const regularFile = isFile(path)

        // then
        expect(exists).toBe(kind !== 'absent')
        expect(regularFile).toBe(kind === 'file')
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}

for (const [bytes, expected] of [
  [0, '0B'],
  [1023, '1023B'],
  [1024, '1.0KB'],
  [2150, '2.1KB'],
] as const) {
  test(
    [
      `given a file containing ${bytes} bytes`,
      'when formatting its size',
      'it should use bytes below 1024 and otherwise kilobytes to one decimal',
    ].join(', '),
    () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'crust-files-'))
      try {
        const path = join(root, 'bytes.txt')
        writeFileSync(path, 'a'.repeat(bytes))

        // when
        const actual = humanSize(path)

        // then
        expect(actual).toBe(expected)
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}
