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
import type { Page } from 'playwright'
import {
  browserTestsEnabled,
  launchChromium,
  phoneViewport,
  startHarnessServer,
  viewportWidths,
} from '@/lib/testing'
import {
  fixtureDbAt,
  insertActivityRun,
  insertSession,
} from '../../../../../server/trace-db-fixture.test'

const waitForAddress = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  output = '',
): Promise<string> => {
  const address = output.match(/visualizer api\s+(http:\/\/localhost:\d+)/)?.[1]
  if (address) return address.replace('localhost', '127.0.0.1')
  const next = await reader.read()
  if (next.done) throw new Error(`API exited before listening: ${output}`)
  return waitForAddress(reader, output + new TextDecoder().decode(next.value))
}

const waitForChildren = async (
  path: string,
  remaining = 200,
): Promise<readonly string[]> => {
  const lines = existsSync(path)
    ? readFileSync(path, 'utf8').trim().split('\n')
    : []
  if (lines.length === 8) return lines
  if (remaining === 0)
    throw new Error(`Expected 8 child receipts, got ${lines.length}`)
  await Bun.sleep(20)
  return waitForChildren(path, remaining - 1)
}

const typeInstruction = async (page: Page, text: string) => {
  await page.locator('textarea:visible').focus()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.insertText(text)
}

const submit = async (
  page: Page,
  label: string,
  path: string,
  expected: Readonly<Record<string, unknown>>,
) => {
  const received = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(path),
  )
  await page.getByRole('button', { name: label, exact: true }).click()
  const response = await received
  expect(response.status()).toBe(200)
  expect(response.request().postDataJSON()).toEqual(expected)
  expect(response.request().headers()['x-crust-token']).toBe('disposable-token')
  return response.json()
}

test.skipIf(!browserTestsEnabled)(
  [
    'given the running visualizer and an isolated trace database',
    'when every run-control action is submitted through the browser',
    'it should reach the real HTTP handlers and dispatch the typed commands with the same child arguments',
  ].join(', '),
  async () => {
    // given — real HTTP, SQLite, handoff files and child processes; no request
    // interception. Only the expensive agent/lifecycle execution is replaced
    // with deterministic argument recorders in this disposable workspace.
    const root = mkdtempSync(join(tmpdir(), 'crust-controls-http-'))
    const data = join(root, '.pi-crust', 'data')
    const db = join(data, 'crust.db')
    const runtime = join(root, 'runtime')
    mkdirSync(data, { recursive: true })
    mkdirSync(runtime)
    const receipt = join(root, 'children.jsonl')
    const recorder = `import { appendFileSync } from 'node:fs';
if (process.argv[2] === 'config') {
  process.stdout.write('[]')
} else {
  appendFileSync(${JSON.stringify(receipt)}, JSON.stringify(process.argv.slice(1)) + '\\n')
}`
    writeFileSync(join(runtime, 'cli.ts'), recorder)
    fixtureDbAt(db)
    const runs = ['running', 'waiting', 'failed', 'finished'] as const
    for (const runId of runs) {
      insertSession(db, {
        run_id: runId,
        status:
          runId === 'failed'
            ? 'fail'
            : runId === 'finished'
              ? 'success'
              : runId,
        engineer: 'browser-verification',
        lifecycle: 'disposable',
        request: '# Verify the controls\n\nKeep every action reachable.',
        started_at: new Date().toISOString(),
        ...(runId === 'running' ? {} : { ended_at: new Date().toISOString() }),
        workspace_root: root,
        branch: 'verification',
        vcs_root: '',
        repository_root: '',
      })
      const directory = join(data, 'sessions', runId)
      mkdirSync(join(directory, 'context_handoff'), { recursive: true })
      writeFileSync(
        join(directory, 'invocation.json'),
        JSON.stringify({
          command: 'run',
          argv: [],
          cwd: root,
        }),
      )
      writeFileSync(
        join(directory, 'context_handoff', 'result.md'),
        '# Result\n\nA real handoff file.',
      )
      insertActivityRun(db, {
        activity_run_id: `${runId}-build`,
        run_id: runId,
        seq: 1,
        name: 'build',
        kind: 'agent',
        owner: 'builder',
        status: 'success',
        description:
          'Verify the presentation without calling an external model.',
        started_at: new Date(Date.now() - 1000).toISOString(),
        ended_at: new Date().toISOString(),
      })
    }
    const api = Bun.spawn(
      [
        'bun',
        new URL('../../../../../server/index.ts', import.meta.url).pathname,
      ],
      {
        cwd: root,
        env: {
          ...process.env,
          CRUST_DB: db,
          CRUST_BE_PORT: '0',
          CRUST_HOME: root,
          HOME: join(root, 'user'),
          CRUST_TOKEN: 'disposable-token',
          CRUST_MACHINE_CONFIG: join(root, 'absent-config.yaml'),
          CRUST_WORKSPACES: '',
          CRUST_ALL_WORKTREES: '',
        },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    )
    try {
      const address = await waitForAddress(api.stdout.getReader())
      const { server: frontend, base } = await startHarnessServer({
        apiTarget: address,
      })
      try {
        const browser = await launchChromium()
        try {
          const page = await browser.newPage({
            viewport: {
              width: viewportWidths.xl,
              height: phoneViewport.height,
            },
          })
          page.setDefaultTimeout(10_000)
          const openRun = async (runId: string, detail = false) => {
            await page.goto(
              `${base}/#/${runId}${detail ? `/${runId}-build` : ''}`,
            )
            await page.locator('textarea:visible').waitFor()
          }

          for (const tier of ['base', 'xl'] as const) {
            await page.setViewportSize({
              width: viewportWidths[tier],
              height: phoneViewport.height,
            })
            for (const theme of [
              'Dark',
              'Light',
              'Match the system',
              'High contrast',
            ]) {
              await openRun('running')
              await page.getByRole('button', { name: /^Theme:/ }).click()
              await page
                .getByRole('option', { name: theme, exact: true })
                .click()
              const geometry = await page.evaluate(() => ({
                actual: document.documentElement.scrollWidth,
                available: document.documentElement.clientWidth,
              }))
              expect(geometry.actual, `${tier}: ${theme}`).toBeLessThanOrEqual(
                geometry.available,
              )
              await page
                .getByRole('button')
                .filter({ hasText: 'Result' })
                .click()
              const viewer = page
                .getByRole('dialog')
                .filter({ hasText: 'A real handoff file.' })
              await viewer.waitFor()
              const panel = await viewer.locator(':scope > div').boundingBox()
              expect(panel?.height).toBeLessThanOrEqual(phoneViewport.height)
              await page.keyboard.press('Escape')
            }
          }
          await page.setViewportSize({
            width: viewportWidths.xl,
            height: phoneViewport.height,
          })

          // when — message actions start the same command as the terminal.
          await openRun('running')
          await typeInstruction(page, 'Steer the running activity.')
          const refused = page.waitForResponse(
            (response) =>
              response.request().method() === 'POST' &&
              new URL(response.url()).pathname.endsWith('/messages'),
          )
          await page
            .getByRole('button', { name: 'steer now', exact: true })
            .click()
          expect((await refused).status()).toBe(401)
          await page.getByPlaceholder('CRUST_TOKEN').focus()
          await page.keyboard.insertText('disposable-token')
          await page
            .getByRole('button', { name: 'save token', exact: true })
            .click()
          await submit(page, 'steer now', '/messages', {
            kind: 'steer',
            message: 'Steer the running activity.',
            from: 'the web app',
          })
          await typeInstruction(page, 'Queue the follow-up.')
          await submit(page, 'queue for after', '/messages', {
            kind: 'follow_up',
            message: 'Queue the follow-up.',
            from: 'the web app',
          })
          await page.getByRole('button', { name: 'abort', exact: true }).click()
          await page.keyboard.press('Escape')
          await page.getByRole('button', { name: 'abort', exact: true }).click()
          const verdict = await submit(page, 'abort the run', '/messages', {
            kind: 'abort',
            message: '',
            from: 'the web app',
          })

          // then
          expect(verdict).toMatchObject({
            outcome: 'not_effective',
            reason: 'no live process is recorded for this run',
          })
          await page
            .getByText(
              'the abort did not take effect: no live process is recorded for this run',
              { exact: true },
            )
            .waitFor()

          // when
          // then — each decision starts the corresponding resume command.
          await openRun('waiting')
          for (const { label, action, text } of [
            {
              label: 'approve',
              action: 'approve',
              text: '',
            },
            {
              label: 'answer',
              action: 'answer',
              text: 'Use the existing behavior.',
            },
            {
              label: 'end',
              action: 'end',
              text: 'Keep the original payload.',
            },
          ]) {
            await typeInstruction(page, text)
            await submit(page, label, '/decision', {
              action,
              text,
              from: 'the web app',
            })
          }

          // when
          // then — finished activities retain ask, amend and resume.
          await openRun('failed', true)
          await typeInstruction(page, 'Why did this fail?')
          await submit(page, 'ask', '/consult', {
            mode: 'ask',
            question: 'Why did this fail?',
          })
          await typeInstruction(page, 'Amend this document.')
          await submit(page, "amend this activity's document", '/consult', {
            mode: 'amend',
            question: 'Amend this document.',
          })
          await typeInstruction(page, 'Continue with this note.')
          await submit(page, 'pick it up where it stopped', '/resume', {
            note: 'Continue with this note.',
          })
          // Detached workers acknowledge arguments, rather than making a paid
          // model call. Wait for all eight launches before deleting the tree.
          const children = (await waitForChildren(receipt)).map((line) =>
            JSON.parse(line),
          )
          expect(
            children.every(
              (argv) =>
                argv[0]?.endsWith('/runtime/cli.ts') &&
                ['message', 'resume', 'ask', 'amend'].includes(argv[1] ?? ''),
            ),
          ).toBe(true)
          expect(children).toContainEqual([
            realpathSync(join(runtime, 'cli.ts')),
            'message',
            'running',
            '--kind',
            'steer',
            '--',
            'Steer the running activity.',
          ])
          expect(children).toContainEqual([
            realpathSync(join(runtime, 'cli.ts')),
            'message',
            'running',
            '--kind',
            'follow-up',
            '--',
            'Queue the follow-up.',
          ])
          expect(children).toContainEqual([
            realpathSync(join(runtime, 'cli.ts')),
            'resume',
            'waiting',
            '--decision',
            'end',
            '--detach',
            '--',
            'Keep the original payload.',
          ])
          expect(children).toContainEqual([
            realpathSync(join(runtime, 'cli.ts')),
            'resume',
            'failed',
            '--detach',
            '--',
            'Continue with this note.',
          ])
        } finally {
          await browser.close()
        }
      } finally {
        await frontend.close()
      }
    } finally {
      api.kill()
      await api.exited
      rmSync(root, { recursive: true, force: true })
    }
  },
  60_000,
)
