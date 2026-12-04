import { expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SKIP_INTEGRATION } from '../../../../testing/integration'
import { resumeRecordedRun } from './resume-recorded-run'

const fixture = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'resume-recorded-')))
  const dir = join(root, 'run-id')
  mkdirSync(dir)
  const output = join(root, 'output.json')
  const entry = join(root, 'entry.ts')
  writeFileSync(
    entry,
    `await Bun.write(${JSON.stringify(output)},JSON.stringify({argv:process.argv.slice(2),cwd:process.cwd()}))`,
  )
  return {
    root,
    dir,
    entry,
    output,
    [Symbol.dispose]: () => rmSync(root, { recursive: true, force: true }),
  }
}
for (const attachment of ['attached', 'detached'] as const)
  test.skipIf(SKIP_INTEGRATION)(
    [
      'given a command-named invocation',
      `when resumed ${attachment}`,
      'it should start the dispatcher entry preserving prompt boundaries and cwd',
    ].join(', '),
    async () => {
      // given
      using f = fixture()
      writeFileSync(
        join(f.dir, 'invocation.json'),
        JSON.stringify({
          command: 'gh-issue',
          argv: ['two word prompt', '-id=old', '-r', '--approve-after', 'plan'],
          cwd: f.root,
        }),
      )
      // when
      const actual = resumeRecordedRun(f.dir, attachment, f.entry)
      if (actual.finished) expect(await actual.finished).toBe(0)
      else
        for (let i = 0; i < 200 && !existsSync(f.output); i++)
          await Bun.sleep(10)
      // then
      expect(actual.started).toBe(true)
      expect(actual.command).toContain(f.entry)
      expect(JSON.parse(readFileSync(f.output, 'utf8'))).toEqual({
        argv: [
          'gh-issue',
          'two word prompt',
          '--approve-after',
          'plan',
          '--run-id',
          'run-id',
          '--resume',
        ],
        cwd: f.root,
      })
    },
  )
for (const text of [
  undefined,
  'not JSON',
  '{"argv":["bun","/x/runtime/commands/run.ts"],"cwd":"/repo"}',
])
  test(
    [
      `given an absent or old invocation ${String(text)}`,
      'when resuming',
      'it should start nothing and explain the refusal',
    ].join(', '),
    () => {
      // given
      using f = fixture()
      if (text !== undefined)
        writeFileSync(join(f.dir, 'invocation.json'), text)
      // when
      const actual = resumeRecordedRun(f.dir, 'attached', f.entry)
      // then
      expect(actual.started).toBe(false)
      expect(actual.reason).toContain(
        text === undefined ? 'no invocation.json' : 'earlier version',
      )
      expect(existsSync(f.output)).toBe(false)
    },
  )
test.skipIf(SKIP_INTEGRATION)(
  [
    'given a resumed child terminated by signal',
    'when attached',
    'it should carry the conventional signal status',
  ].join(', '),
  async () => {
    // given
    using f = fixture()
    writeFileSync(f.entry, "process.kill(process.pid,'SIGTERM')")
    writeFileSync(
      join(f.dir, 'invocation.json'),
      JSON.stringify({ command: 'run', argv: [], cwd: f.root }),
    )
    // when
    const actual = resumeRecordedRun(f.dir, 'attached', f.entry)
    // then
    expect(await actual.finished).toBe(143)
  },
)
