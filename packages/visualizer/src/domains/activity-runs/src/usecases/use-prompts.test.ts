import { expect, test } from 'bun:test'
import { createElement } from 'react'
import {
  mount,
  reply,
  serveApi,
  until,
} from '@/lib/testing/component-fixture.test'
import type { ActivityRun } from '../typedefs/activity-run'
import { type TPrompts, usePrompts } from './use-prompts'

const activity = (
  runId: string,
  kind: ActivityRun['kind'] = 'agent',
): ActivityRun => ({
  activity_run_id: `${runId}-build`,
  run_id: runId,
  seq: 1,
  name: 'build',
  kind,
  owner: 'builder',
  description: '',
  status: 'success',
  error: '',
  started_at: '',
  ended_at: '',
})
const Host = ({ row }: Readonly<{ row: ActivityRun }>) => {
  const prompts = usePrompts(row, 'fixture')
  return createElement('pre', {}, JSON.stringify(prompts))
}
const read = (container: HTMLElement): TPrompts =>
  JSON.parse(container.textContent ?? '{}')
const route = (row: ActivityRun) =>
  `GET /api/sessions/${row.run_id}/agents/builder/prompts`

test(
  [
    'given a code Activity Run',
    'when reading its prompts',
    'it should stay idle with no panels or prompts request',
  ].join(', '),
  async () => {
    // given
    const row = activity('prompts-code', 'code')
    await using api = await serveApi({})
    // when
    await using view = await mount(createElement(Host, { row }), api.url)
    // then
    expect(read(view.container)).toEqual({ state: 'idle', panels: [] })
    expect(api.requests).toEqual([])
  },
)

test(
  [
    'given recorded system and user prompts',
    'when an agent loads its prompts',
    'it should transition from loading to ordered panels with text, lines and HTML',
  ].join(', '),
  async () => {
    // given
    const row = activity('prompts-recorded')
    let release = () => {}
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    await using api = await serveApi({
      [route(row)]: async () => {
        await pending
        return reply({
          system: '# Policy\nKeep records.',
          user: '**Build** it.',
        })
      },
    })
    // when
    await using view = await mount(createElement(Host, { row }), api.url)
    try {
      expect(read(view.container)).toEqual({ state: 'loading', panels: [] })
    } finally {
      release()
    }
    await until(() => read(view.container).state === 'ready')
    // then
    const panels = read(view.container).panels
    expect(
      panels.map(({ id, title, text, lines }) => ({ id, title, text, lines })),
    ).toEqual([
      {
        id: 'system',
        title: 'system prompt',
        text: '# Policy\nKeep records.',
        lines: 2,
      },
      { id: 'user', title: 'user prompt', text: '**Build** it.', lines: 1 },
    ])
    expect(panels[0]?.html).toContain('<h1>Policy</h1>')
    expect(panels[1]?.html).toContain('<strong>Build</strong>')
  },
)

for (const [status, state] of [
  [404, 'ready'],
  [500, 'error'],
] as const) {
  test(
    [
      `given a prompts request returning ${status}`,
      'when reading agent prompts',
      `it should report ${state} with no panels`,
    ].join(', '),
    async () => {
      // given
      const row = activity(`prompts-response-${status}`)
      await using api = await serveApi({ [route(row)]: reply({}, status) })
      // when
      await using view = await mount(createElement(Host, { row }), api.url)
      await until(() => read(view.container).state === state)
      // then
      expect(read(view.container)).toEqual({ state, panels: [] })
    },
  )
}

test(
  [
    'given an agent whose prompts already loaded',
    'when polling with a new object and remounting the same run and agent',
    'it should reuse ready panels without a second prompts request',
  ].join(', '),
  async () => {
    // given
    const row = activity('prompts-cached')
    await using api = await serveApi({
      [route(row)]: reply({ user: 'Build it.' }),
    })
    {
      await using view = await mount(createElement(Host, { row }), api.url)
      await until(() => read(view.container).state === 'ready')
      // when
      await view.render(createElement(Host, { row: { ...row } }))
      // then
      expect(read(view.container).state).toBe('ready')
    }
    await using remounted = await mount(
      createElement(Host, { row: { ...row } }),
      api.url,
    )
    expect(read(remounted.container).state).toBe('ready')
    expect(read(remounted.container).panels[0]?.text).toBe('Build it.')
    expect(
      api.requests.filter(({ url }) => url.includes('/prompts')),
    ).toHaveLength(1)
  },
)
