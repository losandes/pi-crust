import { expect, mock, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act, createElement, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { noColors, type TCurrentColors } from '../typedefs/current-colors'
import type { TColorRequest } from './current-colors'
import {
  createUseCurrentColors,
  type TUseCurrentColors,
} from './use-current-colors'

const request: TColorRequest = {
  key: 'repository:/repo',
  workspace: 'main',
  runId: 'run',
}
const answer: TCurrentColors = {
  activities: { build: 'lime' },
  lanes: {},
  problem: '',
}

const Probe = ({
  useColors,
  requests,
  onAnswer,
}: Readonly<{
  useColors: TUseCurrentColors
  requests: readonly TColorRequest[]
  onAnswer: (answers: ReadonlyMap<string, TCurrentColors>) => void
}>) => {
  onAnswer(useColors(requests))
  return undefined
}

const withHook = async (
  fetchColors: Parameters<typeof createUseCurrentColors>[0],
  check: (
    hook: Readonly<{
      render: (requests: readonly TColorRequest[]) => Promise<void>
      answers: () => ReadonlyMap<string, TCurrentColors>
    }>,
  ) => Promise<void>,
) => {
  GlobalRegistrator.register()
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const useColors = createUseCurrentColors(fetchColors)
  let latest: ReadonlyMap<string, TCurrentColors> = new Map()
  try {
    await check({
      render: async (requests) => {
        await act(() => {
          root.render(
            createElement(
              StrictMode,
              undefined,
              createElement(Probe, {
                useColors,
                requests,
                onAnswer: (answers) => {
                  latest = answers
                },
              }),
            ),
          )
        })
      },
      answers: () => latest,
    })
  } finally {
    await act(() => root.unmount())
    container.remove()
    await GlobalRegistrator.unregister()
  }
}

const rerender = async (
  hook: Readonly<{
    render: (requests: readonly TColorRequest[]) => Promise<void>
  }>,
) => {
  for (const _ of Array.from({ length: 12 }))
    await hook.render([{ ...request }])
}

test(
  [
    'given a pending colour request under StrictMode',
    'when it resolves after repeated renders',
    'it should ask once and only then store its exact answer',
  ].join(', '),
  async () => {
    // given
    const pending = Promise.withResolvers<TCurrentColors>()
    const fetchColors = mock(() => pending.promise)
    await withHook(fetchColors, async (hook) => {
      // when
      await hook.render([request])
      await rerender(hook)
      // then
      expect(fetchColors.mock.calls).toHaveLength(1)
      expect(hook.answers().has(request.key)).toBe(false)
      // when
      await act(() => pending.resolve(answer))
      await rerender(hook)
      // then
      expect(hook.answers().get(request.key)).toBe(answer)
      expect(fetchColors.mock.calls).toHaveLength(1)
    })
  },
)

test(
  [
    'given an unreadable colour answer under StrictMode',
    'when rerendered twelve times',
    'it should store the problem unchanged without retrying',
  ].join(', '),
  async () => {
    // given
    const problem = noColors('offline')
    const fetchColors = mock(async () => problem)
    await withHook(fetchColors, async (hook) => {
      // when
      await hook.render([request])
      await rerender(hook)
      // then
      expect(hook.answers().get(request.key)).toBe(problem)
      expect(fetchColors.mock.calls).toHaveLength(1)
    })
  },
)

test(
  [
    'given a never-resolving colour request under StrictMode',
    'when rerendered twelve times',
    'it should neither retry nor create an answer',
  ].join(', '),
  async () => {
    // given
    const fetchColors = mock(() => new Promise<TCurrentColors>(() => {}))
    await withHook(fetchColors, async (hook) => {
      // when
      await hook.render([request])
      await rerender(hook)
      // then
      expect(fetchColors.mock.calls).toHaveLength(1)
      expect(hook.answers().size).toBe(0)
    })
  },
)

test(
  [
    'given one resolved key under StrictMode',
    'when another key is added',
    'it should ask once more and retain both answers',
  ].join(', '),
  async () => {
    // given
    const second = { key: 'tree:/other', workspace: 'other', runId: 'two' }
    const other = noColors('second')
    const fetchColors = mock(async (_workspace: string, runId: string) =>
      runId === 'run' ? answer : other,
    )
    await withHook(fetchColors, async (hook) => {
      await hook.render([request])
      // when
      await hook.render([request, second])
      // then
      expect(fetchColors.mock.calls).toEqual([
        ['main', 'run'],
        ['other', 'two'],
      ])
      expect(hook.answers().get(request.key)).toBe(answer)
      expect(hook.answers().get(second.key)).toBe(other)
    })
  },
)

test(
  [
    'given duplicate keys under StrictMode',
    'when requesting their colours',
    'it should use only the first request arguments',
  ].join(', '),
  async () => {
    // given
    const fetchColors = mock(
      async (_workspace: string, _runId: string) => answer,
    )
    await withHook(fetchColors, async (hook) => {
      // when
      await hook.render([
        request,
        { ...request, workspace: 'other', runId: 'two' },
      ])
      // then
      expect(fetchColors.mock.calls).toEqual([['main', 'run']])
    })
  },
)

test(
  [
    'given an unmounted view under StrictMode @SC5',
    'when a new view mounts after configuration changes',
    'it should request and show the new answer',
  ].join(', '),
  async () => {
    // given
    let current = answer
    const fetchColors = mock(async () => current)
    await withHook(fetchColors, async (hook) => {
      // when
      await hook.render([request])
      // then
      expect(hook.answers().get(request.key)).toBe(answer)
    })
    current = { ...answer, activities: { build: 'rose' } }
    await withHook(fetchColors, async (hook) => {
      // when
      await hook.render([request])
      // then
      expect(hook.answers().get(request.key)).toBe(current)
      expect(fetchColors.mock.calls).toHaveLength(2)
    })
  },
)
