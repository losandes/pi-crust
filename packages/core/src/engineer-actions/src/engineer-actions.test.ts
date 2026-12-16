import { expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ENGINEER_ACTION_FILENAME,
  freshEngineerAction,
  type TPendingEngineerAction,
  takePendingEngineerAction,
  writePendingEngineerAction,
} from './engineer-actions'

const pending: TPendingEngineerAction = {
  action: 'answer',
  text: 'the answer\nsecond line',
  activity: '',
  at: '2026-01-02T00:00:00.000Z',
}

for (const initial of ['missing directory', 'existing file']) {
  test(
    [
      `given a pending action and an ${initial}`,
      'when written and taken',
      'it should round trip and remove the file',
    ].join(', '),
    () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'engineer-action-'))
      const dir = join(root, 'session')
      const path = join(dir, ENGINEER_ACTION_FILENAME)
      try {
        if (initial === 'existing file') {
          mkdirSync(dir)
          writeFileSync(path, 'old')
        }
        // when
        const written = writePendingEngineerAction(dir)(pending)
        const actual = takePendingEngineerAction(dir)
        // then
        expect(written).toEqual({ status: 'ok', data: path })
        expect(actual).toEqual(pending)
        expect(existsSync(path)).toBe(false)
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}

test(
  [
    'given a session directory with no pending action file',
    'when taking the pending action',
    'it should return no action',
  ].join(', '),
  () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'engineer-action-'))
    try {
      // when
      const actual = takePendingEngineerAction(dir)
      // then
      expect(actual).toBeUndefined()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given a file where a directory is needed',
    'when writing an action',
    'it should return an error without throwing',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'engineer-action-'))
    const path = join(root, 'file')
    writeFileSync(path, 'blocked')
    try {
      // when
      const actual = writePendingEngineerAction(join(path, 'session'))(pending)
      // then
      expect(actual.status).toBe('error')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

for (const content of [
  'not json',
  '{}',
  JSON.stringify(pending),
  'directory',
]) {
  for (const removalFails of [false, true]) {
    test(
      [
        `given ${content} with removal failure ${removalFails}`,
        'when taking the pending action',
        'it should return only valid content and attempt removal once',
      ].join(', '),
      () => {
        // given
        const dir = mkdtempSync(join(tmpdir(), 'engineer-action-'))
        const path = join(dir, ENGINEER_ACTION_FILENAME)
        if (content === 'directory') mkdirSync(path)
        else writeFileSync(path, content)
        let calls: readonly string[] = []
        try {
          // when
          const actual = takePendingEngineerAction(dir, (file) => {
            calls = [...calls, file]
            if (removalFails) throw new Error('cannot remove')
            rmSync(file, { recursive: true })
          })
          // then
          expect(actual).toEqual(
            content === JSON.stringify(pending) ? pending : undefined,
          )
          expect(calls).toEqual([path])
          expect(existsSync(path)).toBe(removalFails)
          if (removalFails && content !== 'directory')
            expect(readFileSync(path, 'utf8')).toBe(content)
        } finally {
          rmSync(dir, { recursive: true, force: true })
        }
      },
    )
  }
}

test(
  [
    'given a directory at the pending path',
    'when taking with default removal',
    'it should swallow read and removal failures',
  ].join(', '),
  () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'engineer-action-'))
    const path = join(dir, ENGINEER_ACTION_FILENAME)
    mkdirSync(path)
    try {
      // when
      const actual = takePendingEngineerAction(dir)
      // then
      expect(actual).toBeUndefined()
      expect(existsSync(path)).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

const freshnessCases = [
  { name: 'no stop', stoppedAt: undefined, actions: [], keep: true },
  { name: 'equal stop', stoppedAt: pending.at, actions: [], keep: true },
  {
    name: 'earlier stop',
    stoppedAt: '2026-01-01T00:00:00.000Z',
    actions: [],
    keep: true,
  },
  { name: 'invalid stop', stoppedAt: 'invalid', actions: [], keep: true },
  {
    name: 'later amendment',
    stoppedAt: undefined,
    actions: [{ action: 'amend', at: '2026-01-03T00:00:00.000Z' }],
    keep: true,
  },
  {
    name: 'different action',
    stoppedAt: undefined,
    actions: [{ action: 'amend', at: pending.at }],
    keep: true,
  },
  {
    name: 'different time',
    stoppedAt: undefined,
    actions: [{ action: pending.action, at: '2026-01-03T00:00:00.000Z' }],
    keep: true,
  },
  {
    name: 'later stop',
    stoppedAt: '2026-01-03T00:00:00.000Z',
    actions: [],
    keep: false,
  },
  {
    name: 'recorded identity',
    stoppedAt: undefined,
    actions: [pending],
    keep: false,
  },
]
for (const { name, stoppedAt, actions, keep } of freshnessCases) {
  test(
    [
      `given ${name}`,
      'when checking freshness',
      `it should ${keep ? 'keep' : 'discard'} the action`,
    ].join(', '),
    () => {
      // given
      // when
      const actual = freshEngineerAction(pending, { stoppedAt, actions })
      // then
      expect(actual).toEqual(keep ? pending : undefined)
    },
  )
}

test(
  [
    'given no pending action, no stop time and no recorded actions',
    'when checking freshness',
    'it should keep nothing',
  ].join(', '),
  () => {
    // given
    const recorded = { stoppedAt: undefined, actions: [] }
    // when
    const actual = freshEngineerAction(undefined, recorded)
    // then
    expect(actual).toBeUndefined()
  },
)
