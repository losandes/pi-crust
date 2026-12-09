import { expect, test } from 'bun:test'
import { flushExit } from './flush-exit'

test(
  [
    'given buffered output streams',
    'when the dispatcher exits',
    'it should flush both streams before invoking exit',
  ].join(', '),
  async () => {
    // given
    let seen: readonly string[] = []
    const stream = (name: string) => ({
      write: (_text: string, done: () => void) => {
        queueMicrotask(() => {
          seen = [...seen, name]
          done()
        })
      },
    })
    // when
    await flushExit({
      stdout: stream('stdout'),
      stderr: stream('stderr'),
      exit: (code) => {
        seen = [...seen, String(code)]
      },
    })(7)
    // then
    expect(seen).toEqual(['stdout', 'stderr', '7'])
  },
)
