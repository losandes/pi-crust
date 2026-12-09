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
import { integrationTestsEnabled } from '../src/lib/testing'
import { fixtureDbAt, insertSession } from './trace-db-fixture.test'
import { NO_RUNTIME, TOKEN_HEADER } from './writes'

const addressOf = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  output = '',
): Promise<string> => {
  const address = output.match(/visualizer api\s+(http:\/\/localhost:\d+)/)?.[1]
  if (address) return address.replace('localhost', '127.0.0.1')
  const next = await reader.read()
  if (next.done) throw new Error(`server exited before listening: ${output}`)
  return addressOf(reader, output + new TextDecoder().decode(next.value))
}

for (const located of [true, false]) {
  test.skipIf(!integrationTestsEnabled)(
    [
      `given a viewer with ${located ? 'an override installation' : 'no installation record'}`,
      'when failed and waiting sessions are resumed through HTTP',
      'it should use the selected installation or report failure while retaining the decision',
    ].join(', '),
    async () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'crust-resume-http-'))
      const data = join(root, 'data')
      const db = join(data, 'crust.db')
      const home = join(root, 'user')
      const receipt = join(root, 'receipts.jsonl')
      const installations = ['A', 'B'].map((name) => join(root, name))
      for (const installation of installations) {
        mkdirSync(join(installation, 'runtime'), { recursive: true })
        writeFileSync(
          join(installation, 'runtime/cli.ts'),
          `import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(receipt)}, JSON.stringify({ script: process.argv[1], args: process.argv.slice(2), cwd: process.cwd(), data: process.env.CRUST_DATA_DIR }) + '\\n')`,
        )
      }
      fixtureDbAt(db)
      for (const id of ['failed', 'waiting', 'messages']) {
        insertSession(db, {
          run_id: id,
          status: id === 'waiting' ? 'waiting' : 'fail',
          engineer: 'tester',
          lifecycle: 'test',
          started_at: new Date().toISOString(),
          ended_at: new Date().toISOString(),
          workspace_root: root,
          branch: 'main',
          vcs_root: '',
          repository_root: root,
        })
        const directory = join(data, 'sessions', id)
        mkdirSync(directory, { recursive: true })
        writeFileSync(
          join(directory, 'invocation.json'),
          JSON.stringify({
            command: 'run',
            argv: ['request'],
            cwd: root,
          }),
        )
      }
      mkdirSync(home)
      const { CRUST_HOME: _override, ...baseEnv } = process.env
      const child = Bun.spawn(['bun', join(import.meta.dir, 'index.ts')], {
        cwd: root,
        env: {
          ...baseEnv,
          HOME: home,
          CRUST_DB: db,
          CRUST_WORKSPACES: '',
          CRUST_BE_PORT: '0',
          CRUST_TOKEN: 'fixture-token',
          CRUST_HOME: located ? installations[1] : home,
        },
        stdout: 'pipe',
        stderr: 'pipe',
      })
      try {
        const base = await addressOf(child.stdout.getReader())
        const post = (path: string, body: Readonly<Record<string, string>>) =>
          fetch(base + path, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              [TOKEN_HEADER]: 'fixture-token',
            },
            body: JSON.stringify(body),
          })
        // when
        const resumed = await post('/api/sessions/failed/resume', {})
        const decision = await post('/api/sessions/waiting/decision', {
          action: 'answer',
          text: '  the answer  ',
        })
        const messaged = await post('/api/sessions/messages/messages', {
          kind: 'steer',
          message: 'live instruction',
          from: 'tester',
        })
        // then
        expect(messaged.status).toBe(located ? 200 : 503)
        expect(resumed.status).toBe(located ? 200 : 503)
        expect(decision.status).toBe(located ? 200 : 503)
        if (located) {
          for (
            let attempt = 0;
            attempt < 100 &&
            (!existsSync(receipt) ||
              readFileSync(receipt, 'utf8').trim().split('\n').length < 3);
            attempt++
          )
            await Bun.sleep(20)
          const lines = readFileSync(receipt, 'utf8').trim().split('\n')
          expect(lines.length).toBe(3)
          const argv = lines.map((line) => JSON.parse(line).args)
          expect(argv).toEqual([
            ['resume', 'failed', '--detach'],
            [
              'resume',
              'waiting',
              '--decision',
              'answer',
              '--detach',
              '--',
              '  the answer  ',
            ],
            [
              'message',
              'messages',
              '--kind',
              'steer',
              '--',
              'live instruction',
            ],
          ])
          expect(
            lines.every((line) => line.includes('/B/runtime/cli.ts')),
          ).toBe(true)
          expect(
            lines.every((line) => line.includes(JSON.stringify(data))),
          ).toBe(true)
        } else {
          expect(await resumed.json()).toEqual({ error: NO_RUNTIME })
          expect(await decision.json()).toEqual({ error: NO_RUNTIME })
          expect(await messaged.json()).toEqual({ error: NO_RUNTIME })
          expect(existsSync(receipt)).toBe(false)
        }
      } finally {
        child.kill()
        await child.exited
        rmSync(root, { recursive: true, force: true })
      }
    },
    20_000,
  )
}
