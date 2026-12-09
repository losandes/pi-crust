import { expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { ActivityRun } from '@/domains/activity-runs'
import type { EventRow } from '@/domains/events'
import { PollIntervalContext } from '@/lib/polling'
import type { SessionDetail } from '../typedefs/session'
import { createUseTrace, type TTrace, type TUseTraceDeps } from './use-trace'

const activity = (id: string): ActivityRun => ({
  activity_run_id: id,
  run_id: 'run',
  kind: 'agent',
  owner: 'builder',
  name: id === 'plan2' ? 'plan' : id,
  seq: 1,
  description: '',
  error: '',
  status: id === 'plan2' ? 'running' : 'success',
  started_at: '2026-11-26T00:00:00Z',
  ended_at: '',
})
const event = (rowid: number, type: EventRow['type'] = 'log'): EventRow => ({
  rowid,
  event_id: `event-${rowid}`,
  run_id: 'run',
  activity_run_id: 'build',
  parent_id: '',
  type,
  name: 'regression',
  payload_json: '{"to":"plan","because":"tests"}',
  tokens: 0,
  started_at: '',
  ended_at: '',
})
const detail = (rows: readonly ActivityRun[]): SessionDetail => ({
  imported_from: '',
  imported_by: [],
  session: {
    run_id: 'run',
    lifecycle: 'build',
    request: '',
    status: 'running',
    engineer: 'tester',
    started_at: '',
    ended_at: '',
    total_tokens: 0,
    total_cost: 0,
    archived: 0,
    workspace: 'main',
    workspace_root: '',
    repository_root: '',
    branch: '',
    name: '',
  },
  activityRuns: [...rows],
  agents: [],
  usage: { read: 0, written: 0 },
  handoff_dir: '',
})
const until = async (ready: () => boolean) => {
  for (const _ of Array.from({ length: 100 })) {
    if (ready()) return
    await act(async () => {
      await Bun.sleep(5)
    })
  }
  expect(ready()).toBe(true)
}
const Probe = ({
  useTrace,
  record,
}: Readonly<{
  useTrace: ReturnType<typeof createUseTrace>
  record: (trace: TTrace) => void
}>) => {
  record(useTrace('run', 'main'))
  return undefined
}

const withHook = async (
  deps: TUseTraceDeps,
  check: (
    states: () => readonly TTrace[],
    unmount: () => Promise<void>,
  ) => Promise<void>,
) => {
  GlobalRegistrator.register()
  let states: readonly TTrace[] = []
  const useTrace = createUseTrace(deps)
  const record = (trace: TTrace) => {
    states = [...states, trace]
  }
  const container = document.createElement('div')
  const root = createRoot(container)
  let mounted = true
  const unmount = async () => {
    if (!mounted) return
    mounted = false
    await act(() => root.unmount())
  }
  try {
    await act(() =>
      root.render(
        createElement(
          PollIntervalContext.Provider,
          { value: 25 },
          createElement(Probe, { useTrace, record }),
        ),
      ),
    )
    await check(() => states, unmount)
  } finally {
    await unmount()
    await GlobalRegistrator.unregister()
  }
}

for (const failure of ['envelopes', 'gates', 'second page'] as const) {
  test(
    [
      `given committed history and a one-time ${failure} failure`,
      'when a regression arrives and the next tick recovers',
      'it should retry the uncommitted cursor and deliver every event exactly once with the rows',
    ].join(', '),
    async () => {
      // given
      let history = [event(1, 'tool_call')]
      let rows = [activity('build')]
      let armed = false
      let failed = false
      let calls: readonly {
        tick: number
        kind: string
        after?: number
        args: readonly unknown[]
      }[] = []
      let tick = 0
      let failedTick = 0
      const fail = (kind: string) => {
        if (armed && !failed && failure === kind) {
          failed = true
          failedTick = tick
          throw new Error('transient')
        }
      }
      const deps: TUseTraceDeps = {
        fetchSession: (runId, workspace) => {
          expect([runId, workspace]).toEqual(['run', 'main'])
          tick += 1
          calls = [
            ...calls,
            { tick, kind: 'session', args: [runId, workspace] },
          ]
          return Promise.resolve(detail(rows))
        },
        fetchEvents: async (runId, after, limit, workspace) => {
          expect([runId, limit, workspace]).toEqual(['run', 1000, 'main'])
          await Promise.resolve()
          calls = [
            ...calls,
            {
              tick,
              kind: 'events',
              after,
              args: [runId, after, limit, workspace],
            },
          ]
          if (after === 2) fail('second page')
          const fresh = history.filter((row) => row.rowid > after)
          const page =
            armed && failure === 'second page' ? fresh.slice(0, 1) : fresh
          return {
            events: page,
            cursor: page.at(-1)?.rowid ?? after,
            has_more: page.length < fresh.length,
          }
        },
        fetchEnvelopes: async (...args) => {
          await Promise.resolve()
          calls = [...calls, { tick, kind: 'envelopes', args }]
          fail('envelopes')
          return []
        },
        fetchGates: async (...args) => {
          await Promise.resolve()
          calls = [...calls, { tick, kind: 'gates', args }]
          fail('gates')
          return []
        },
      }
      await withHook(deps, async (states, unmount) => {
        await until(() => states().at(-1)?.loaded === true)
        // when
        history = [...history, event(2), event(3, 'activity_run_end')]
        rows = [...rows, activity('plan2')]
        armed = true
        await until(() => states().some((state) => state.error === 'transient'))
        const errorIndex = states().findIndex(
          (state) => state.error === 'transient',
        )
        // then
        expect(
          states()
            .slice(0, errorIndex + 1)
            .every((state) => state.activityRuns.length < 2),
        ).toBe(true)
        // when
        await until(() => states().at(-1)?.events.length === 3)
        await unmount()
        // then
        expect(
          states()
            .at(-1)
            ?.events.map((row) => row.rowid),
        ).toEqual([1, 2, 3])
        expect(states().at(-1)?.error).toBeUndefined()
        expect(
          states().every(
            (state) =>
              state.activityRuns.length < 2 ||
              state.events.some((row) => row.rowid === 2),
          ),
        ).toBe(true)
        const starts = calls.filter((call) => call.kind === 'session')
        for (const start of starts) {
          expect(
            calls.find(
              (call) => call.tick === start.tick && call.kind === 'events',
            ),
          ).toBeDefined()
          expect(calls.indexOf(start)).toBeLessThan(
            calls.findIndex(
              (call) => call.tick === start.tick && call.kind === 'events',
            ),
          )
        }
        const firstEventPerTick = starts.map(
          (start) =>
            calls.find(
              (call) => call.tick === start.tick && call.kind === 'events',
            )?.after,
        )
        expect(firstEventPerTick[0]).toBe(0)
        expect(
          calls.find(
            (call) => call.kind === 'events' && call.tick === failedTick,
          )?.after,
        ).toBe(1)
        expect(
          calls.find(
            (call) => call.kind === 'events' && call.tick === failedTick + 1,
          )?.after,
        ).toBe(1)
        const count = calls.length
        await act(async () => {
          await Bun.sleep(60)
        })
        expect(calls).toHaveLength(count)
      })
    },
  )
}

test(
  [
    'given a loaded trace with no new events',
    'when polling again',
    'it should retain event identity and avoid side tables',
  ].join(', '),
  async () => {
    // given
    let reads = 0
    let sides = 0
    const deps: TUseTraceDeps = {
      fetchSession: () => {
        reads += 1
        return Promise.resolve(detail([activity('build')]))
      },
      fetchEvents: async (_, after) => ({
        events: after === 0 ? [event(1)] : [],
        cursor: 1,
        has_more: false,
      }),
      fetchEnvelopes: () => {
        sides += 1
        return Promise.resolve([])
      },
      fetchGates: () => {
        sides += 1
        return Promise.resolve([])
      },
    }
    // when
    await withHook(deps, async (states, unmount) => {
      await until(() => reads >= 3 && states().at(-1)?.loaded === true)
      await unmount()
      const loaded = states().filter((state) => state.loaded)
      // then
      expect(sides).toBe(2)
      expect(loaded.at(-1)?.events).toBe(loaded[0]?.events)
    })
  },
)

for (const reject of [false, true]) {
  test(
    [
      `given an in-flight session read that will ${reject ? 'reject' : 'resolve'}`,
      'when unmounting before its completion',
      'it should discard the result and stop polling',
    ].join(', '),
    async () => {
      // given
      const pending = Promise.withResolvers<SessionDetail>()
      let reads = 0
      const deps: TUseTraceDeps = {
        fetchSession: () => {
          reads += 1
          return pending.promise
        },
        fetchEvents: async () => ({ events: [], cursor: 0, has_more: false }),
        fetchEnvelopes: async () => [],
        fetchGates: async () => [],
      }
      // when
      await withHook(deps, async (states, unmount) => {
        await act(async () => {
          await Bun.sleep(60)
        })
        expect(reads).toBe(1)
        await unmount()
        const count = states().length
        await act(async () => {
          if (reject) pending.reject('offline')
          else pending.resolve(detail([]))
          await Bun.sleep(30)
        })
        // then
        expect(states()).toHaveLength(count)
        expect(reads).toBe(1)
      })
    },
  )
}

test(
  [
    'given an API rejection without an Error object',
    'when polling the trace',
    'it should display its string reason',
  ].join(', '),
  async () => {
    // given
    const deps: TUseTraceDeps = {
      fetchSession: () => Promise.reject('offline'),
      fetchEvents: async () => ({ events: [], cursor: 0, has_more: false }),
      fetchEnvelopes: async () => [],
      fetchGates: async () => [],
    }
    // when
    await withHook(deps, async (states) => {
      await until(() => states().at(-1)?.error === 'offline')
      // then
      expect(states().at(-1)?.loaded).toBe(false)
    })
  },
)

test(
  [
    'given run links that change between poll ticks',
    'when the trace is loaded and polled again',
    'it should initialize empty links and replace both from each detail',
  ].join(', '),
  async () => {
    // given
    let source = 'first'
    const deps: TUseTraceDeps = {
      fetchSession: async () => ({
        ...detail([]),
        imported_from: source,
        imported_by: [source],
      }),
      fetchEvents: async () => ({ events: [], cursor: 0, has_more: false }),
      fetchEnvelopes: async () => [],
      fetchGates: async () => [],
    }
    // when
    await withHook(deps, async (states) => {
      await until(() => states().at(-1)?.loaded === true)
      // then
      expect(states()[0]?.importedFrom).toBe('')
      expect(states()[0]?.importedBy).toEqual([])
      expect(states().at(-1)?.importedFrom).toBe('first')
      source = 'second'
      await until(() => states().at(-1)?.importedFrom === 'second')
      expect(states().at(-1)?.importedBy).toEqual(['second'])
    })
  },
)
