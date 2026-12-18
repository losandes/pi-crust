import { expect, test } from 'bun:test'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  changed,
  diffHandoff,
  readAll,
  restoreAll,
  snapshotHandoff,
} from './handoff-snapshot'

const scratch = (): string => mkdtempSync(join(tmpdir(), 'crust-handoff-'))

test(
  [
    'given data/handoff-snapshot::diffHandoff',
    'when a activity rewrites a file to different content of the same length',
    'it should report it as modified',
  ].join(', '),
  () => {
    // given — the case a directory listing cannot see, and the one worth
    // catching: design.md still exists, with somebody else's design in it
    const dir = scratch()
    writeFileSync(join(dir, 'design.md'), 'AAAA')
    const before = snapshotHandoff(dir)

    // when
    writeFileSync(join(dir, 'design.md'), 'BBBB')
    const actual = diffHandoff(before, snapshotHandoff(dir))

    // then
    expect(actual).toEqual({
      created: [],
      modified: ['design.md'],
      deleted: [],
    })
  },
)

test(
  [
    'given data/handoff-snapshot::diffHandoff',
    'when a activity creates, deletes and leaves files alone',
    'it should separate what it made from what it took',
  ].join(', '),
  () => {
    // given — creation is a activity's own output; deletion is damage to another
    // activity's, and the two must never be reported as the same thing
    const dir = scratch()
    writeFileSync(join(dir, 'plan.md'), 'plan')
    writeFileSync(join(dir, 'scout_findings.md'), 'findings')
    const before = snapshotHandoff(dir)

    // when
    writeFileSync(join(dir, 'design.md'), 'design')
    rmSync(join(dir, 'plan.md'))

    // then
    expect(diffHandoff(before, snapshotHandoff(dir))).toEqual({
      created: ['design.md'],
      modified: [],
      deleted: ['plan.md'],
    })
  },
)

test(
  [
    'given data/handoff-snapshot::snapshotHandoff',
    'when an agent writes into a subdirectory',
    'it should see the files there too',
  ].join(', '),
  () => {
    // given — an agent told to write "a document" may well make a folder for
    // it, and a top-level-only snapshot reports the whole subtree as nothing
    const dir = scratch()
    mkdirSync(join(dir, 'research'), { recursive: true })
    writeFileSync(join(dir, 'research', 'sources.md'), 'sources')

    // when
    const actual = snapshotHandoff(dir)

    // then
    expect([...actual.keys()]).toEqual(['research/sources.md'])
  },
)

test(
  [
    'given data/handoff-snapshot::snapshotHandoff',
    'when the directory does not exist yet',
    'it should read as empty rather than throwing',
  ].join(', '),
  () => {
    // given — the first activityRun of a run can start before anything has been
    // written, and observation must never be what fails an activity run
    const missing = join(scratch(), 'not-created-yet')

    // when
    const actual = snapshotHandoff(missing)

    // then
    expect([...actual.keys()]).toEqual([])
    expect(changed(diffHandoff(actual, actual))).toEqual(false)
  },
)

test(
  [
    'given data/handoff-snapshot::readAll',
    'when copies are taken before an activity run runs',
    'it should hold the bytes needed to undo damage git cannot',
  ].join(', '),
  () => {
    // given — the session directory is gitignored, which is both why an agent
    // may write there and why nothing could restore it
    const dir = scratch()
    writeFileSync(join(dir, 'design.md'), 'the original design')

    // when
    const copies = readAll(dir, ['design.md', 'never-existed.md'])

    // then
    expect([...copies.keys()]).toEqual(['design.md'])
    expect(copies.get('design.md')?.toString()).toEqual('the original design')
  },
)

test(
  [
    'given data/handoff-snapshot::snapshotHandoff',
    'when a file in the directory cannot be read',
    'it should skip that file and still record the readable ones',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    using _scratch = {
      [Symbol.dispose]: () => rmSync(dir, { recursive: true, force: true }),
    }
    writeFileSync(join(dir, 'design.md'), 'design')
    writeFileSync(join(dir, 'plan.md'), 'plan')
    chmodSync(join(dir, 'design.md'), 0o000)

    // when
    const actual = snapshotHandoff(dir)

    // then
    expect([...actual.keys()]).toEqual(['plan.md'])
  },
)

test(
  [
    'given data/handoff-snapshot::snapshotHandoff',
    'when the handoff path exists but cannot be listed as a directory',
    'it should yield an empty snapshot rather than throw',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    using _scratch = {
      [Symbol.dispose]: () => rmSync(dir, { recursive: true, force: true }),
    }
    const path = join(dir, 'handoff')
    writeFileSync(path, 'not a directory')

    // when
    const actual = snapshotHandoff(path)

    // then
    expect(actual.size).toBe(0)
  },
)

test(
  [
    'given data/handoff-snapshot::restoreAll',
    'when a copy cannot be written back',
    'it should report it as not restored rather than throw',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    using _scratch = {
      [Symbol.dispose]: () => rmSync(dir, { recursive: true, force: true }),
    }
    const path = join(dir, 'handoff')
    writeFileSync(path, 'not a directory')
    const originals = new Map([['design.md', Buffer.from('original')]])

    // when
    const actual = restoreAll(path, originals, ['design.md'])

    // then
    expect(actual).toEqual([])
  },
)

test(
  [
    'given data/handoff-snapshot::restoreAll',
    'when another activity deleted a locked document together with its directory',
    'it should recreate the document from its saved copy and report it as restored',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    using _scratch = {
      [Symbol.dispose]: () => rmSync(dir, { recursive: true, force: true }),
    }
    const document = 'reviews/plan_readiness.md'
    const path = join(dir, document)
    mkdirSync(join(dir, 'reviews'), { recursive: true })
    writeFileSync(path, 'the original document')
    chmodSync(path, 0o444)
    const originals = readAll(dir, [document])
    rmSync(join(dir, 'reviews'), { recursive: true })

    // when
    const restored = restoreAll(dir, originals, [document])

    // then
    expect(restored).toEqual([document])
    expect(readFileSync(path, 'utf8')).toBe('the original document')
  },
)
