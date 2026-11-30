import { expect, test } from 'bun:test'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  placeMachineExamples,
  placementReport,
  readSnapshot,
  snapshotFaults,
} from './machine-examples'

const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), 'crust-examples-'))
  const source = join(root, 'source')
  mkdirSync(source)
  writeFileSync(join(source, 'b.example.toml'), 'b\r\n')
  writeFileSync(join(source, 'a.example.toml'), 'a\n')
  mkdirSync(join(source, 'ignored'))
  return {
    root,
    source,
    directory: join(root, 'machine/config'),
    [Symbol.dispose]: () => rmSync(root, { recursive: true, force: true }),
  }
}

for (const kind of ['directory', 'file', 'symlink'] as const) {
  test(
    [
      `given an existing ${kind}`,
      'when placing examples',
      'it should leave the entry unchanged',
    ].join(', '),
    () => {
      // given
      using f = fixture()
      const directory = join(f.root, 'owned')
      if (kind === 'directory') mkdirSync(directory)
      if (kind === 'file') writeFileSync(directory, 'mine')
      if (kind === 'symlink') symlinkSync(join(f.root, 'missing'), directory)
      const before = lstatSync(directory)
      // when
      const actual = placeMachineExamples(f.source)(directory)
      // then
      expect(actual).toEqual({ status: 'ok', data: [] })
      expect(lstatSync(directory).mtimeMs).toBe(before.mtimeMs)
      if (kind === 'file') expect(readFileSync(directory, 'utf8')).toBe('mine')
    },
  )
}

test(
  [
    'given an absent nested target',
    'when placing examples',
    'it should copy only regular files byte for byte in sorted order',
  ].join(', '),
  () => {
    // given
    using f = fixture()
    writeFileSync(join(f.root, 'history'), 'keep')
    // when
    const actual = placeMachineExamples(f.source)(f.directory)
    // then
    expect(actual).toEqual({
      status: 'ok',
      data: ['a.example.toml', 'b.example.toml'],
    })
    expect(readSnapshot(f.directory)).toEqual(readSnapshot(f.source))
    expect(readFileSync(join(f.root, 'history'), 'utf8')).toBe('keep')
  },
)

test(
  [
    'given a colliding staging file',
    'when placing repeatedly then retrying after its owner removes it',
    'it should preserve the collision and later place normally',
  ].join(', '),
  () => {
    // given
    using f = fixture()
    const staging = `${f.directory}.placing-${process.pid}`
    mkdirSync(join(f.root, 'machine'))
    writeFileSync(staging, 'owned bytes')
    // when
    const first = placeMachineExamples(f.source)(f.directory)
    const second = placeMachineExamples(f.source)(f.directory)
    // then
    expect(first.status).toBe('error')
    expect(second.status).toBe('error')
    expect(existsSync(f.directory)).toBe(false)
    expect(lstatSync(staging).isFile()).toBe(true)
    expect(readFileSync(staging, 'utf8')).toBe('owned bytes')
    rmSync(staging)
    expect(placeMachineExamples(f.source)(f.directory).status).toBe('ok')
    expect(readSnapshot(f.directory)).toEqual(readSnapshot(f.source))
  },
)

test(
  [
    'given a missing source',
    'when placement fails after staging',
    'it should clean only its own staging directory',
  ].join(', '),
  () => {
    // given
    using f = fixture()
    // when
    const actual = placeMachineExamples(join(f.root, 'missing'))(f.directory)
    // then
    expect(actual.status).toBe('error')
    expect(existsSync(f.directory)).toBe(false)
    expect(readdirSync(join(f.root, 'machine'))).toEqual([])
  },
)

test(
  [
    'given a blocked parent',
    'when checking placement',
    'it should settle the filesystem error',
  ].join(', '),
  () => {
    // given
    using f = fixture()
    writeFileSync(join(f.root, 'blocker'), 'file')
    // when
    const actual = placeMachineExamples(f.source)(
      join(f.root, 'blocker/config'),
    )
    // then
    expect(actual.status).toBe('error')
  },
)

test(
  [
    'given absent, empty, non-directory and nested paths',
    'when taking snapshots',
    'it should distinguish absence and encode regular files recursively',
  ].join(', '),
  () => {
    // given
    using f = fixture()
    writeFileSync(join(f.source, 'ignored/nested'), 'nested')
    // when
    const actual = readSnapshot(f.source)
    // then
    expect(actual).toEqual({
      'a.example.toml': Buffer.from('a\n').toString('base64'),
      'b.example.toml': Buffer.from('b\r\n').toString('base64'),
      'ignored/nested': Buffer.from('nested').toString('base64'),
    })
    expect(readSnapshot(join(f.root, 'missing'))).toBeUndefined()
    expect(readSnapshot(join(f.source, 'a.example.toml'))).toEqual({})
    expect(readSnapshot(join(f.root, 'source/ignored/missing'))).toBeUndefined()
  },
)

for (const [expected, found, faults] of [
  [undefined, undefined, []],
  [undefined, {}, ['directory exists, expected none']],
  [{}, undefined, ['directory is absent']],
  [{ a: 'x' }, { a: 'x' }, []],
  [
    { a: 'x', b: 'y' },
    { a: 'z', c: 'v' },
    ['file differs: a', 'missing file b', 'unexpected file c'],
  ],
] as const) {
  test(
    [
      `given snapshots ${JSON.stringify([expected, found])}`,
      'when comparing them',
      'it should name every difference',
    ].join(', '),
    () => {
      // given
      // when
      const actual = snapshotFaults('probe')(expected, found)
      // then
      expect(actual).toEqual(faults.map((fault) => `probe: ${fault}`))
    },
  )
}

test(
  [
    'given placement outcomes',
    'when rendering a report',
    'it should name placed paths or explain failure and stay silent for existing entries',
  ].join(', '),
  () => {
    // given
    const report = placementReport('/source', '/target')
    // when
    const placed = report({ status: 'ok', data: ['a'] })
    // then
    expect(placed).toEqual([
      '  machine examples: placed 1 file(s) in /target — inert until copied to an active name',
      '    + /target/a',
    ])
    expect(report({ status: 'ok', data: [] })).toEqual([])
    expect(report({ status: 'error', error: new Error('blocked') })).toEqual([
      '  machine examples: not placed in /target — blocked',
      '    copy them by hand from /source',
    ])
  },
)
