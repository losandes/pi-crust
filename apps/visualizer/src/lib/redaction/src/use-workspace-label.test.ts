import { expect, mock, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { createRedactor, type TRedactor } from './redactor'
import { createUseWorkspaceLabel } from './use-workspace-label'

const Probe = ({
  workspace,
  useLabel,
  onLabel,
}: Readonly<{
  workspace: string | undefined
  useLabel: (workspace: string | undefined) => string | undefined
  onLabel: (workspace: string | undefined, label: string | undefined) => void
}>) => {
  onLabel(workspace, useLabel(workspace))
  return undefined
}

const withLabel = async (
  base: () => Promise<TRedactor>,
  check: (
    hook: Readonly<{
      render: (workspace?: string) => Promise<void>
      current: () => string | undefined
      seen: readonly (readonly [string | undefined, string | undefined])[]
    }>,
  ) => Promise<void>,
) => {
  GlobalRegistrator.register()
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const useLabel = createUseWorkspaceLabel({ base })
  let latest: string | undefined
  const onLabel = mock(
    (_workspace: string | undefined, label: string | undefined) => {
      latest = label
    },
  )
  try {
    await check({
      render: async (workspace) => {
        await act(() =>
          root.render(createElement(Probe, { workspace, useLabel, onLabel })),
        )
      },
      current: () => latest,
      seen: onLabel.mock.calls,
    })
  } finally {
    await act(() => root.unmount())
    container.remove()
    await GlobalRegistrator.unregister()
  }
}

const redactor = createRedactor({ enabled: true, home: '/Users/ada' })

for (const workspace of [undefined, '']) {
  test(
    [
      `given workspace ${JSON.stringify(workspace)}`,
      'when rendering the label hook',
      'it should return undefined without asking the store',
    ].join(', '),
    async () => {
      // given
      const base = mock(async () => redactor)
      // when
      await withLabel(base, async (hook) => {
        await hook.render(workspace)
        // then
        expect(hook.current()).toBeUndefined()
        expect(base).not.toHaveBeenCalled()
      })
    },
  )
}

for (const enabled of [true, false]) {
  test(
    [
      `given a pending store with redaction ${enabled}`,
      'when health resolves for the current workspace',
      'it should replace the absent label with the configured display label',
    ].join(', '),
    async () => {
      // given
      const pending = Promise.withResolvers<TRedactor>()
      const base = mock(() => pending.promise)
      await withLabel(base, async (hook) => {
        await hook.render('ada')
        expect(hook.current()).toBeUndefined()
        // when
        await act(() =>
          pending.resolve(createRedactor({ enabled, home: '/Users/ada' })),
        )
        // then
        expect(hook.current()).toBe(enabled ? '~' : 'ada')
        expect(base).toHaveBeenCalledTimes(1)
      })
    },
  )
}

test(
  [
    'given a rejected base request',
    'when rerendering the same argument and then changing it',
    'it should remain closed without retrying until the argument changes',
  ].join(', '),
  async () => {
    // given
    const base = mock<() => Promise<TRedactor>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(redactor)
    await withLabel(base, async (hook) => {
      await hook.render('ada')
      // when
      await hook.render('ada')
      // then
      expect(hook.current()).toBeUndefined()
      expect(base).toHaveBeenCalledTimes(1)
      // when
      await hook.render('tree-b')
      // then
      expect(hook.current()).toBe('tree-b')
      expect(base).toHaveBeenCalledTimes(2)
    })
  },
)

test(
  [
    'given a resolved home label and a pending next workspace',
    'when changing the argument and later clearing it',
    'it should never draw a result from the previous argument',
  ].join(', '),
  async () => {
    // given
    const pending = Promise.withResolvers<TRedactor>()
    const base = mock<() => Promise<TRedactor>>()
      .mockResolvedValueOnce(redactor)
      .mockImplementation(() => pending.promise)
    await withLabel(base, async (hook) => {
      await hook.render('ada')
      expect(hook.current()).toBe('~')
      // when
      await hook.render('tree-b')
      // then
      expect(hook.current()).toBeUndefined()
      expect(
        hook.seen
          .filter(([workspace]) => workspace === 'tree-b')
          .every(([, label]) => label === undefined),
      ).toBe(true)
      // when
      await act(() => pending.resolve(redactor))
      // then
      expect(hook.current()).toBe('tree-b')
      // when
      await hook.render('')
      // then
      expect(hook.current()).toBeUndefined()
      expect(base).toHaveBeenCalledTimes(2)
    })
  },
)

test(
  [
    'given an old pending health request',
    'when the argument changes before it resolves',
    'it should ignore its completion and await the new request',
  ].join(', '),
  async () => {
    // given
    const old = Promise.withResolvers<TRedactor>()
    const next = Promise.withResolvers<TRedactor>()
    const base = mock<() => Promise<TRedactor>>()
      .mockImplementationOnce(() => old.promise)
      .mockImplementationOnce(() => next.promise)
    await withLabel(base, async (hook) => {
      await hook.render('ada')
      await hook.render('tree-b')
      // when
      await act(() => old.resolve(redactor))
      // then
      expect(hook.current()).toBeUndefined()
      // when
      await act(() => next.resolve(redactor))
      // then
      expect(hook.current()).toBe('tree-b')
      expect(
        hook.seen.some(
          ([workspace, label]) => workspace === 'tree-b' && label === '~',
        ),
      ).toBe(false)
    })
  },
)

test(
  [
    'given an unmounted hook with pending health',
    'when health completes and the hook mounts again',
    'it should ignore the old completion and ask the store on the new mount',
  ].join(', '),
  async () => {
    // given
    const pending = Promise.withResolvers<TRedactor>()
    const base = mock<() => Promise<TRedactor>>()
      .mockImplementationOnce(() => pending.promise)
      .mockResolvedValue(redactor)
    await withLabel(base, async (hook) => {
      await hook.render('ada')
    })
    // when
    await act(() => pending.resolve(redactor))
    await withLabel(base, async (hook) => {
      await hook.render('ada')
      // then
      expect(hook.current()).toBe('~')
      expect(base).toHaveBeenCalledTimes(2)
    })
  },
)
