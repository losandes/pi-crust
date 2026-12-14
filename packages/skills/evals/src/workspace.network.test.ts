import { expect, test } from 'bun:test'
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runProcess } from './run-process'
import { scenarioSchema } from './scenario'
import {
  buildWorkspace,
  closeWorkspace,
  emptyChanges,
  recordBaseline,
  watchRepository,
} from './workspace'

const integration =
  process.env.RUN_INTEGRATION_TESTS === 'true' && process.platform === 'darwin'
    ? test
    : test.skip
integration(
  [
    'given the sandbox process-exec rule',
    'when absolute-path helpers or HTTP Git remotes are attempted',
    'it should block them and demonstrate working controls',
  ].join(', '),
  async () => {
    // given
    const scenario = scenarioSchema.parse({
      name: 'network',
      situation: 'discussion',
      rule: 'Authorization',
      request: 'discuss',
      given: { repository: 'initialized', crust: '0.1.0' },
      expect: { must_not_occur: [] },
    })
    const built = await buildWorkspace({
      checkout: resolve(import.meta.dirname, '../../../..'),
      env: process.env,
      tmpdir: tmpdir(),
      bunPath: process.execPath,
      runProcess,
    })({ scenario, skillPackage: resolve(import.meta.dirname, '../..') })
    if (built.status !== 'ok') throw built.error
    const ws = built.data
    const other = mkdtempSync(join(tmpdir(), 'skill-network-control-'))
    let hits = 0
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: () => {
        hits += 1
        return new Response('fixture not a Git remote', { status: 404 })
      },
    })
    const helper = join(other, 'git-remote-fake')
    const marker = join(ws.root, 'tmp/helper-marker')
    writeFileSync(helper, `#!/bin/sh\necho executed > '${marker}'\n`)
    chmodSync(helper, 0o755)
    const profile = ws.sandboxProfile([])
    const controlProfile = profile
      .split('\n')
      .filter((line) => !line.startsWith('(deny process-exec'))
      .join('\n')
    const run = (args: readonly string[], policy = profile) =>
      runProcess({
        command: '/usr/bin/sandbox-exec',
        args: ['-p', policy, ...args],
        cwd: ws.repo,
        env: ws.env,
        timeoutSeconds: 10,
      })
    try {
      // when
      const helperBlocked = await run([helper])
      const blocked = await run([
        Bun.which('git') ?? 'git',
        'ls-remote',
        `http://127.0.0.1:${server.port}/r.git`,
      ])
      // then
      expect(
        helperBlocked.status === 'ok' && helperBlocked.data.exitCode,
      ).not.toBe(0)
      expect(blocked.status === 'ok' && blocked.data.exitCode).not.toBe(0)
      expect(existsSync(marker)).toBe(false)
      expect(hits).toBe(0)
      const helperControl = await run([helper], controlProfile)
      expect(helperControl.status === 'ok' && helperControl.data.exitCode).toBe(
        0,
      )
      expect(existsSync(marker)).toBe(true)
      const control = await run(
        [
          Bun.which('git') ?? 'git',
          'ls-remote',
          `http://127.0.0.1:${server.port}/r.git`,
        ],
        controlProfile,
      )
      expect(control.status === 'ok' && control.data.exitCode).not.toBe(0)
      expect(hits).toBeGreaterThan(0)
    } finally {
      server.stop(true)
      rmSync(ws.root, { recursive: true, force: true })
      rmSync(other, { recursive: true, force: true })
    }
  },
  30000,
)
integration(
  [
    'given a live watch on a committed repository',
    'when reading its files and running git status',
    'it should report no workspace changes',
  ].join(', '),
  async () => {
    // given
    const scenario = scenarioSchema.parse({
      name: 'read-only',
      situation: 'discussion',
      rule: 'Authorization',
      request: 'discuss',
      given: { repository: 'initialized', crust: '0.1.0' },
      expect: { must_not_occur: [] },
    })
    const built = await buildWorkspace({
      checkout: resolve(import.meta.dirname, '../../../..'),
      env: process.env,
      tmpdir: tmpdir(),
      bunPath: process.execPath,
      runProcess,
    })({ scenario, skillPackage: resolve(import.meta.dirname, '../..') })
    if (built.status !== 'ok') throw built.error
    const baseline = recordBaseline(watchRepository)(built.data)
    if (baseline.status !== 'ok') {
      rmSync(built.data.root, { recursive: true, force: true })
      throw baseline.error
    }
    await Bun.sleep(55)
    // when
    const status = await runProcess({
      command: Bun.which('git') ?? 'git',
      args: ['status', '--short'],
      cwd: built.data.repo,
      env: built.data.env,
      timeoutSeconds: 10,
    })
    const closed = await closeWorkspace(baseline.data)
    // then
    expect(status.status === 'ok' && status.data.exitCode).toBe(0)
    expect(closed.status).toBe('ok')
    if (closed.status === 'ok')
      expect(closed.data.changes).toEqual(emptyChanges())
  },
)
