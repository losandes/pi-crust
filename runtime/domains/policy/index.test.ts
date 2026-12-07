import { expect, test } from 'bun:test'
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { governToolCall, resolveCanonicalPath } from './index'

test(
  [
    'given the public policy API and a real alias to a protected target',
    'when governing a read with the filesystem resolver',
    'it should block the protected target through the public integration',
  ].join(', '),
  () => {
    // given
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'crust-policy-api-')))
    try {
      mkdirSync(join(root, 'private'))
      writeFileSync(join(root, 'private/secret.txt'), 'synthetic')
      symlinkSync('private/secret.txt', join(root, 'alias.txt'))

      // when
      const actual = governToolCall({
        call: { toolName: 'read', input: { path: 'alias.txt' } },
        settings: {
          repoRoot: root,
          dataDir: 'run-data',
          handoffDir: '',
          protectedFiles: ['private/'],
          protectedPolicy: { read: 'block', write: 'block' },
          ignoredPolicy: { read: 'warn', write: 'block' },
        },
        isIgnored: () => false,
        canonicalOf: resolveCanonicalPath,
      })

      // then
      expect(actual).toEqual({
        refusals: [
          {
            tool: 'read',
            path: 'private/secret.txt',
            intent: 'read',
            reason: 'protected',
            verb: 'block',
            bestEffort: false,
          },
        ],
        blocked: {
          path: 'private/secret.txt',
          intent: 'read',
          reason: 'protected',
          verb: 'block',
        },
        blockedVia: 'alias.txt',
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)
