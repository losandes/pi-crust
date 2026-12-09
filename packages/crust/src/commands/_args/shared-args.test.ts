import { expect, test } from 'bun:test'
import { defineArgs } from './arg-specs'
import { parseArgs } from './parse-args'
import {
  activityArg,
  configArg,
  dbArg,
  detachArg,
  fileArg,
  runIdArg,
  textArg,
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
      text: textArg,
      detach: detachArg,
      file: fileArg,
      config: configArg,
      db: dbArg,
    })
    // when
    const actual = parseArgs(args)([
      'abc',
      '--detach',
      'build',
      '--file',
      '/unread/file',
      '--config=other.toml',
      '--db',
      '/absent/crust.db',
      'some',
      'words',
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
        text: 'some words',
      },
    })
    expect(detachArg.schema.parse(undefined)).toBe(false)
    expect(detachArg.schema.safeParse('false').success).toBe(false)
    expect(fileArg.schema.safeParse('').success).toBe(false)
  },
)
