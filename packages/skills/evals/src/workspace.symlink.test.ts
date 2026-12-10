import { expect, test } from 'bun:test'
import { rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { scenarioSchema } from './scenario'
import { buildWorkspace, closeWorkspace, recordBaseline } from './workspace'

test(
  [
    'given a scratch repository containing a symbolic link',
    'when recording and closing the workspace',
    'it should inspect the link rather than read its target',
  ].join(', '),
  async () => {
    // given
    const built = await buildWorkspace({
      checkout: resolve(import.meta.dirname, '../../../..'),
      env: {},
      tmpdir: tmpdir(),
      bunPath: process.execPath,
      runProcess: () =>
        Promise.resolve({
          status: 'ok',
          data: {
            exitCode: 0,
            stdout: '',
            stderr: '',
            timedOut: false,
            stdoutLines: [],
          },
        }),
    })({
      scenario: scenarioSchema.parse({
        name: 'symlink',
        situation: 'discussion',
        rule: 'Authorization',
        request: 'discuss',
        given: { repository: 'not-initialized', crust: 'missing' },
        expect: { must_not_occur: [] },
      }),
      skillPackage: resolve(import.meta.dirname, '../..'),
    })
    if (built.status !== 'ok') throw built.error
    try {
      symlinkSync('/nonexistent/fixture-target', join(built.data.repo, 'link'))
      const recorded = recordBaseline(() => ({
        status: 'ok',
        data: { stop: () => Promise.resolve([]) },
      }))(built.data)
      if (recorded.status !== 'ok') throw recorded.error
      // when
      const result = await closeWorkspace(recorded.data)
      // then
      expect(result.status).toBe('ok')
      if (result.status === 'ok')
        expect(result.data.changes.modified).toEqual([])
    } finally {
      rmSync(built.data.root, { recursive: true, force: true })
    }
  },
)
