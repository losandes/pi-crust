import { expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { readFileSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { resolveRunDirectory } from '@polyn/pi-crust-core/run-directories'
import { openDatabase } from '@polyn/pi-crust-core/sqlite'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { readRunState, resolveTraceListing } from '../../domains/trace/index'
import {
  alive,
  processRows,
  stoppableRun,
} from '../../testing/stoppable-run-fixture.test'

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a newly launched stop fixture',
    'when opening its trace database immediately',
    'it should already have the schema needed by readiness polling',
  ].join(', '),
  () => {
    // given
    using fixture = stoppableRun()
    // when
    const db = openDatabase(fixture.dbPath, { readonly: true })
    try {
      const row = db
        .query<{ count: number }, []>('select count(*) as count from sessions')
        .get()
      // then
      expect(row?.count).toBeGreaterThanOrEqual(0)
    } finally {
      db.close()
    }
  },
)

const exitedWithinBound = async (exited: Promise<number>) =>
  Promise.race([
    exited.then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5000)),
  ])

for (const scenario of [
  { name: 'SC1 mid-turn', first: 'hang', chain: 'first' },
  {
    name: 'SC2 between activities',
    first: 'write-then-complete',
    lifecycle: 'stop-fixture' as const,
    task: 'before' as const,
  },
  {
    name: 'SC2 verification command',
    first: 'write-then-complete',
    chain: 'first,second',
    task: 'change' as const,
  },
  { name: 'SC4 descendant tree', first: 'spawn-tree', chain: 'first' },
]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given ${scenario.name}`,
      'when abort is requested',
      'it should exit within 5000 ms without leaving children or starting another activity',
    ].join(', '),
    async () => {
      // given
      using fixture = stoppableRun(scenario)
      await fixture.wait(
        () =>
          fixture
            .trace()
            ?.events.some((event) => event.type === 'agent_start') === true &&
          fixture.log('prompts.log').length === 1,
      )
      const invocation = JSON.parse(
        readFileSync(
          join(
            resolveRunDirectory({
              dbPath: fixture.dbPath,
              sessionsDir: join(fixture.dbPath, '..', 'sessions'),
            })(fixture.runId),
            'invocation.json',
          ),
          'utf8',
        ),
      )
      expect(invocation.command).toBe('run')
      expect(invocation.argv[0]).toBe('fixture request')
      expect(invocation.cwd).toBe(realpathSync(fixture.repo))
      if (scenario.task) {
        await fixture.wait(
          () =>
            fixture
              .trace()
              ?.events.some(
                (event) =>
                  event.name === 'paths_touched' &&
                  event.payload_json?.includes('notes/first.txt'),
              ) === true,
        )
        await fixture.wait(() => fixture.log('tasks.log').length > 0)
        if (scenario.task === 'before')
          expect(
            fixture.trace()?.activityRuns.find((row) => row.name === 'first')
              ?.status,
          ).toBe('success')
      }
      if (scenario.first === 'spawn-tree') {
        await fixture.wait(() => fixture.log('pids.log').length === 2)
        expect(fixture.log('pids.log').every((pid) => alive(Number(pid)))).toBe(
          true,
        )
      }
      // when
      fixture.abort()
      const exited = await exitedWithinBound(fixture.exited)
      // then
      expect(exited).toBe(true)
      expect(fixture.log('prompts.log')).toEqual(['first'])
      expect(
        fixture.trace()?.events.filter((event) => event.type === 'agent_start'),
      ).toHaveLength(1)
      expect(
        fixture.trace()?.activityRuns.some((row) => row.name === 'second'),
      ).toBe(false)
      expect(
        [...fixture.log('pids.log'), ...fixture.log('tasks.log')].every(
          (pid) => !alive(Number(pid)),
        ),
      ).toBe(true)
      if (scenario.first === 'spawn-tree') {
        expect(
          [fixture.child.pid ?? 0, ...fixture.observedPids()].every(
            (pid) => !alive(pid),
          ),
        ).toBe(true)
        expect(
          resolveTraceListing(fixture.dbPath)('procs', fixture.runId),
        ).toEqual({ status: 'ok', data: [] })
      }
    },
    30000,
  )
}

for (const task of [false, true]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given SC3 during ${task ? 'a task' : 'a turn'}`,
      'when SIGTERM reaches the run',
      'it should stop its processes and record stopped',
    ].join(', '),
    async () => {
      // given
      using fixture = stoppableRun(
        task
          ? {
              first: 'write-then-complete',
              chain: 'first,second',
              task: 'change',
            }
          : {},
      )
      await fixture.wait(() => fixture.log('prompts.log').length === 1)
      if (task) {
        await fixture.wait(
          () =>
            fixture
              .trace()
              ?.events.some(
                (event) =>
                  event.name === 'paths_touched' &&
                  event.payload_json?.includes('notes/first.txt'),
              ) === true,
        )
        await fixture.wait(() => fixture.log('tasks.log').length > 0)
      }
      // when
      process.kill(fixture.child.pid ?? 0, 'SIGTERM')
      const exited = await exitedWithinBound(fixture.exited)
      // then
      expect(exited).toBe(true)
      expect(await fixture.exited).toBe(143)
      expect(fixture.trace()?.session.status).toBe('stopped')
      expect(
        fixture.trace()?.activityRuns.some((row) => row.status === 'running'),
      ).toBe(false)
      expect(fixture.observedPids().every((pid) => !alive(pid))).toBe(true)
    },
    30000,
  )
}

for (const late of [false, true]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given ${late ? 'a child born during shutdown' : 'SC5 an unrelated recorded pid'}`,
      'when abort stops the run',
      'it should leave the unrelated process alive',
    ].join(', '),
    async () => {
      // given
      using fixture = stoppableRun({ first: late ? 'spawn-on-term' : 'hang' })
      const unrelated = spawn('sleep', ['300'], {
        detached: true,
        stdio: 'ignore',
      })
      try {
        await fixture.wait(
          () =>
            fixture.log('prompts.log').length === 1 &&
            fixture
              .trace()
              ?.events.some((row) => row.type === 'agent_start') === true,
        )
        if (late)
          expect(
            processRows().some(
              (row) =>
                fixture.observedPids().includes(row.pid) &&
                row.pid === row.pgid,
            ),
          ).toBe(true)
        else {
          const db = openDatabase(fixture.dbPath)
          try {
            db.run(
              'insert into processes (run_id, kind, name, pid, command, started_at) values (?, ?, ?, ?, ?, ?)',
              [
                fixture.runId,
                'agent',
                'reused',
                unrelated.pid,
                'unrelated',
                new Date().toISOString(),
              ],
            )
          } finally {
            db.close()
          }
        }
        // when
        fixture.abort()
        const exited = await exitedWithinBound(fixture.exited)
        // then
        expect(exited).toBe(true)
        expect(alive(unrelated.pid ?? 0)).toBe(true)
        if (late) {
          expect(fixture.log('pids.log')).toHaveLength(1)
          const latePids = fixture.log('pids.log').map(Number)
          expect(
            processRows().filter(
              (row) => latePids.includes(row.pid) && !row.zombie,
            ),
          ).toEqual([])
        }
      } finally {
        if (unrelated.pid)
          safeParseSettlement(() => process.kill(unrelated.pid ?? 0, 'SIGKILL'))
      }
    },
    30000,
  )
}

test.skipIf(SKIP_INTEGRATION)(
  [
    'given SC7 a stopped run',
    'when its events are read ten seconds apart',
    'it should retain the same closed record',
  ].join(', '),
  async () => {
    // given
    using fixture = stoppableRun()
    await fixture.wait(() => fixture.log('prompts.log').length === 1)
    fixture.abort()
    expect(await exitedWithinBound(fixture.exited)).toBe(true)
    const before = fixture.trace()
    // when
    await new Promise((resolve) => setTimeout(resolve, 10000))
    const after = fixture.trace()
    // then
    expect(after?.events.length).toBe(before?.events.length)
    expect(Date.parse(after?.session.ended_at ?? '')).toBeGreaterThanOrEqual(
      Date.parse(after?.events.at(-1)?.started_at ?? ''),
    )
    expect(after?.activityRuns.some((row) => row.status === 'running')).toBe(
      false,
    )
  },
  30000,
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given SC10 an abort after the first Activity',
    'when the recorded Lifecycle is resumed',
    'it should complete without repeating first or consuming the old abort',
  ].join(', '),
  async () => {
    // given
    using fixture = stoppableRun({
      first: 'write-then-complete',
      lifecycle: 'stop-fixture',
      task: 'before',
    })
    await fixture.wait(
      () =>
        fixture
          .trace()
          ?.events.some(
            (row) =>
              row.name === 'paths_touched' &&
              row.payload_json?.includes('notes/first.txt'),
          ) === true,
    )
    await fixture.wait(() => fixture.log('tasks.log').length > 0)
    fixture.abort()
    expect(await exitedWithinBound(fixture.exited)).toBe(true)
    rmSync(join(fixture.root, 'hold'))
    fixture.setBehaviours({ first: 'write-then-complete', second: 'complete' })
    const reader = openDatabase(fixture.dbPath, { readonly: true })
    try {
      reader.query('select count(*) from sessions').get()
      // when
      const resumed = fixture.invoke('resume', [fixture.runId])
      await fixture.wait(() => typeof resumed.child.exitCode === 'number')
      // then
      expect(await resumed.exited).toBe(0)
      expect(fixture.log('prompts.log')).toEqual(['first', 'second'])
      expect(fixture.trace()?.session.status).toBe('success')
    } finally {
      reader.close()
    }
  },
  30000,
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given SC9 a running process',
    'when SIGKILL prevents cleanup',
    'it should read as failed in the state and CLI report',
  ].join(', '),
  async () => {
    // given
    using fixture = stoppableRun()
    await fixture.wait(() => fixture.log('prompts.log').length === 1)
    // when
    process.kill(fixture.child.pid ?? 0, 'SIGKILL')
    await fixture.exited
    const state = readRunState(fixture.dbPath, fixture.runId)
    const report = fixture.invoke('report', [fixture.runId])
    await report.exited
    // then
    expect(state?.status).toBe('fail')
    expect(state?.ended_at).toBeDefined()
    expect(state?.activityRuns.some((row) => row.status === 'running')).toBe(
      false,
    )
    expect(await report.exited).toBe(1)
    expect(stripVTControlCharacters(report.output.join(''))).toContain(
      'status: fail',
    )
  },
  30000,
)
