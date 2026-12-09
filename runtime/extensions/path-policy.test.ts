import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import type { TPathSettings } from '../domains/policy'
import { activateWith } from './path-policy'

type TPi = Parameters<ReturnType<typeof activateWith>>[0]
type THandler = Parameters<TPi['on']>[1]

const registered = (env: Readonly<Record<string, string | undefined>>) => {
  const handlers = new Map<string, THandler>()
  activateWith(env)({ on: (event, handler) => handlers.set(event, handler) })
  return [...handlers.values()]
}

for (const name of ['absent', 'empty', 'unreadable']) {
  test(
    [
      `given an ${name} policy setting`,
      'when activating the extension',
      'it should register no handler',
    ].join(', '),
    () => {
      // given
      const root = realpathSync(
        mkdtempSync(join(tmpdir(), 'crust-extension-setting-')),
      )
      try {
        const env =
          name === 'absent'
            ? {}
            : {
                CRUST_PATH_POLICY:
                  name === 'empty' ? '' : join(root, 'missing.json'),
              }

        // when
        const actual = registered(env)

        // then
        expect(actual).toEqual([])
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}

const cases = [
  {
    name: 'a protected final target',
    toolName: 'read',
    path: 'public-alias.txt',
    target: 'private/secret.txt',
    verb: 'block',
    failedAppend: false,
  },
  {
    name: 'a missing child under a linked directory',
    toolName: 'write',
    path: 'linkdir/new.txt',
    target: 'private/new.txt',
    verb: 'block',
    failedAppend: false,
  },
  {
    name: 'an ignored target',
    toolName: 'read',
    path: 'ignored-alias.txt',
    target: 'ignored/generated.txt',
    verb: 'warn',
    failedAppend: false,
  },
  {
    name: 'an ordinary tracked file',
    toolName: 'read',
    path: 'ordinary.txt',
    target: '',
    verb: 'allow',
    failedAppend: false,
  },
  {
    name: 'a failed refusal append',
    toolName: 'read',
    path: 'public-alias.txt',
    target: 'private/secret.txt',
    verb: 'block',
    failedAppend: true,
  },
  {
    name: 'a call without input',
    toolName: 'read',
    path: undefined,
    target: '',
    verb: 'allow',
    failedAppend: false,
  },
]

for (const { name, toolName, path, target, verb, failedAppend } of cases) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given ${name} in a real repository`,
      `when the extension receives ${toolName}`,
      'it should rule on the symlink target and record governed calls when possible',
    ].join(', '),
    () => {
      // given
      const root = realpathSync(mkdtempSync(join(tmpdir(), 'crust-extension-')))
      try {
        execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: root })
        mkdirSync(join(root, 'private'))
        mkdirSync(join(root, 'ignored'))
        writeFileSync(join(root, 'private/secret.txt'), 'synthetic')
        writeFileSync(join(root, 'ignored/generated.txt'), 'synthetic output')
        writeFileSync(join(root, 'ordinary.txt'), 'ordinary')
        writeFileSync(join(root, '.gitignore'), 'ignored/\n')
        execFileSync('git', ['add', 'ordinary.txt'], { cwd: root })
        symlinkSync('private/secret.txt', join(root, 'public-alias.txt'))
        symlinkSync('private', join(root, 'linkdir'))
        symlinkSync('ignored/generated.txt', join(root, 'ignored-alias.txt'))
        const refusalsPath = join(
          root,
          failedAppend ? 'missing/refusals.jsonl' : 'refusals.jsonl',
        )
        const policy: TPathSettings & Readonly<{ refusalsPath: string }> = {
          repoRoot: root,
          dataDir: 'run-data',
          handoffDir: 'handoff',
          protectedFiles: ['private/'],
          protectedPolicy: { read: 'block', write: 'block' },
          ignoredPolicy: { read: 'warn', write: 'block' },
          refusalsPath,
        }
        const policyPath = join(root, 'policy.json')
        writeFileSync(policyPath, JSON.stringify(policy))
        const handlers = registered({ CRUST_PATH_POLICY: policyPath })

        // when
        const actual = handlers[0]?.(
          path === undefined ? { toolName } : { toolName, input: { path } },
        )

        // then
        expect(handlers).toHaveLength(1)
        if (verb === 'block') {
          expect(actual).toEqual({
            block: true,
            reason:
              `${path} resolves through a symbolic link to ${target}. ${target} is a protected path in this repository's ` +
              `pi-crust.toml, and may not be ${toolName === 'read' ? 'read' : 'written'}. Report this in your envelope rather than working around it.`,
          })
        } else {
          expect(actual).toBeUndefined()
        }
        if (verb === 'allow' || failedAppend) {
          expect(existsSync(refusalsPath)).toBe(false)
        } else {
          const lines = readFileSync(refusalsPath, 'utf8').trim().split('\n')
          expect(lines).toHaveLength(1)
          expect(JSON.parse(lines[0] ?? '')).toEqual({
            tool: toolName,
            path: target,
            intent: toolName === 'read' ? 'read' : 'write',
            reason: verb === 'warn' ? 'ignored' : 'protected',
            verb,
            bestEffort: false,
          })
        }
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}
