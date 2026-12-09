import { expect, test } from 'bun:test'
import {
  chmodSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import { runCrustList } from './run-crust-list.ts'

for (const { name, body, expected } of [
  {
    name: 'success',
    body: 'printf "hello\\n"',
    expected: { outcome: 'ok', stdout: 'hello\n' },
  },
  {
    name: 'nonzero exit',
    body: 'echo diagnostic >&2; exit 2',
    expected: { outcome: 'failed' },
  },
  { name: 'timeout', body: 'sleep 5', expected: { outcome: 'timed-out' } },
  { name: 'missing executable', body: '', expected: { outcome: 'not-found' } },
  {
    name: 'permission denied',
    body: 'exit 0',
    expected: { outcome: 'failed' },
  },
  { name: 'invalid executable', body: '', expected: { outcome: 'failed' } },
]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given ${name}`,
      'when discovering a catalogue',
      'it should settle quietly and within the deadline',
    ].join(', '),
    async () => {
      // given
      const dir = mkdtempSync(join(tmpdir(), 'crust-list-'))
      try {
        const command = join(dir, 'crust')
        if (body) {
          writeFileSync(command, `#!/bin/sh\n${body}\n`)
          chmodSync(command, name === 'permission denied' ? 0o600 : 0o700)
        }
        const start = Date.now()
        // when
        const result = await runCrustList(
          name === 'invalid executable' ? '' : command,
        )({ cwd: dir, timeoutMs: name === 'timeout' ? 200 : 2000 })
        // then
        expect(result).toEqual(expected)
        if (name === 'timeout') expect(Date.now() - start).toBeLessThan(1500)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )
}
test.skipIf(SKIP_INTEGRATION)(
  [
    'given a recording executable',
    'when reading its catalogue',
    'it should receive exactly list --json in the requested directory',
  ].join(', '),
  async () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'crust-argv-'))
    try {
      const command = join(dir, 'crust')
      writeFileSync(
        command,
        '#!/bin/sh\nprintf "%s\\n" "$PWD" "$#" "$1" "$2"\n',
      )
      chmodSync(command, 0o700)
      // when
      const result = await runCrustList(command)({ cwd: dir, timeoutMs: 2000 })
      // then
      expect(result).toEqual({
        outcome: 'ok',
        stdout: `${realpathSync(dir)}\n2\nlist\n--json\n`,
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
