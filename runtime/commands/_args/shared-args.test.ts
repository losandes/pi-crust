import { expect, test } from 'bun:test'
import { defineArgs } from './arg-specs'
import { parseArgs } from './parse-args'
import {
  activityArg,
  configArg,
  dbArg,
  detachArg,
  fileArg,
  noteArg,
  runIdArg,
} from './shared-args'

test(
  [
    'given shared arguments',
    'when flags surround the two positionals',
    'it should parse every common field without reading a file',
  ].join(', '),
  () => {
    // given
    const args = defineArgs({
      runId: runIdArg,
      activity: activityArg,
      detach: detachArg,
      file: fileArg,
      config: configArg,
      db: dbArg,
      note: noteArg,
    })
    // when
    const actual = parseArgs(args)([
      '--note',
      'fix',
      'abc',
      '--detach',
      'build',
      '--file',
      '/unread/file',
      '--config=other.toml',
      '--db',
      '/absent/crust.db',
    ])
    // then
    expect(actual).toEqual({
      status: 'ok',
      data: {
        runId: 'abc',
        activity: 'build',
        detach: true,
        file: '/unread/file',
        config: 'other.toml',
        db: '/absent/crust.db',
        note: 'fix',
      },
    })
    expect(detachArg.schema.parse(undefined)).toBe(false)
    expect(detachArg.schema.safeParse('false').success).toBe(false)
    expect(fileArg.schema.safeParse('').success).toBe(false)
  },
)
