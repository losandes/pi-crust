import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crustConfigSchema } from '../../../../lib/contracts'
import type { TRefusal, TToolCall } from './path-policy'
import { governToolCall, refusalLine } from './path-policy'
import {
  armPolicy,
  refusalsIn,
  settingsFor,
  stopMessage,
} from './path-policy-run'

test(
  [
    'given use-cases/path-policy-run::armPolicy',
    'when a call is armed',
    'it should write the policy where the agent’s own record already lives',
  ].join(', '),
  () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'crust-policy-'))
    try {
      const cfg = crustConfigSchema.parse({
        defaults: { data_dir: '.pi-crust/data' },
      })

      // when
      const actual = armPolicy({
        cfg,
        repoRoot: dir,
        handoffDir: join(
          dir,
          '.pi-crust',
          'data',
          'sessions',
          'run_01',
          'context_handoff',
        ),
        agentDir: join(dir, 'agent'),
        activityRunId: 'run_01_build',
      })

      // then
      expect(actual.env.CRUST_PATH_POLICY).toEqual(
        join(dir, 'agent', 'path_policy_run_01_build.json'),
      )
      expect(
        JSON.parse(readFileSync(actual.env.CRUST_PATH_POLICY ?? '', 'utf8')),
      ).toMatchObject({ dataDir: '.pi-crust/data' })
      expect(refusalsIn(actual.refusals)).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given use-cases/path-policy-run::refusalsIn',
    'when the extension recorded a governed call and then a torn line',
    'it should carry the whole record and drop what it cannot read',
  ].join(', '),
  () => {
    // given
    /*
     * The record of a refusal is worth less than the refusal, which
     * already happened inside the harness. A half-written line must not fail
     * an Activity Run that was otherwise fine.
     */
    const dir = mkdtempSync(join(tmpdir(), 'crust-refusals-'))
    try {
      const path = join(dir, 'path_refusals.jsonl')
      const refusal: TRefusal = {
        tool: 'read',
        path: '.env',
        intent: 'read',
        reason: 'protected',
        verb: 'block',
        bestEffort: false,
      }
      writeFileSync(path, `${JSON.stringify(refusal)}\n{"tool":"read",\n`)

      // when
      const actual = refusalsIn(path)

      // then
      expect(actual).toEqual([refusal])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given use-cases/path-policy-run::stopMessage',
    "when an agent reached a path governed with 'stop'",
    'it should name the agent and every stopped call, and say nothing was rolled back',
  ].join(', '),
  () => {
    // given
    const stopped: readonly TRefusal[] = [
      {
        tool: 'write',
        path: 'specs/plan.md',
        intent: 'write',
        reason: 'protected',
        verb: 'stop',
        bestEffort: false,
      },
    ]

    // when
    const actual = stopMessage('builder', stopped)

    // then
    expect(actual).toContain('builder reached a path this repository governs')
    expect(actual).toContain(refusalLine(stopped[0] as TRefusal))
    expect(actual).toContain('Nothing was changed')
  },
)

test(
  [
    'given use-cases/path-policy-run::settingsFor',
    'when data_dir resolves OUTSIDE the repository, a pooled store',
    'it should leave an agent writing into its own session directory ungoverned, exactly as it is when data_dir sits inside the repository',
  ].join(', '),
  () => {
    // given
    const dir = '/repo'
    const pooledStore = '/pooled-store'
    const cfg = crustConfigSchema.parse({
      defaults: {
        protected_files: ['.pi-crust/config/', `${pooledStore}/`],
        data_dir: pooledStore,
      },
    })
    const handoffDir = join(
      pooledStore,
      'sessions',
      'run_01',
      'context_handoff',
    )
    const resolved = settingsFor(cfg, dir, handoffDir)
    const call: TToolCall = {
      toolName: 'write',
      input: {
        path: join(pooledStore, 'sessions', 'run_01', 'agent_map.json'),
        content: '{}',
      },
    }

    // when
    const actual = governToolCall({
      call,
      settings: resolved,
      canonicalOf: (path) => path,
      isIgnored: () => false,
    })
    const without = governToolCall({
      call,
      settings: { ...resolved, dataDir: '/different-store' },
      canonicalOf: (path) => path,
      isIgnored: () => false,
    })

    // then
    expect(resolved.dataDir).toEqual(pooledStore)
    expect(actual.blocked).toBeUndefined()
    expect(actual.refusals).toEqual([])
    expect(without.blocked?.reason).toEqual('protected')
  },
)
