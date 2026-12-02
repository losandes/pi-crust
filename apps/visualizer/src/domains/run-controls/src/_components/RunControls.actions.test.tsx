import { expect, test } from 'bun:test'
import { createServer } from 'node:http'
import { text as requestText } from 'node:stream/consumers'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { TWriteResult } from '@/lib/api-client'
import { RunControls } from './RunControls'

/*
 * RunControls.decision-prop.test.ts proves the gh-72 fix itself — the
 * `sendDecision` prop is called instead of an import. This file covers the
 * rest of what RunControls does: the running/consult/finished states, the
 * abort confirm dialog, the steer dialog's overwrite/branch outcomes, and
 * the token-refusal field — none of which the domain-graph edge concerned.
 */

type TRequest = Readonly<{ url: string; body: unknown }>

const serveApi = async (
  status: number,
  body: unknown,
): Promise<
  Readonly<{ requests: readonly TRequest[]; url: string }> & AsyncDisposable
> => {
  const requests: TRequest[] = []
  const server = createServer(async (request, response) => {
    const raw = await requestText(request)
    // biome-ignore lint/plugin/no-array-mutation: locally owned request history records asynchronous arrivals until this server is disposed
    requests.push({
      url: request.url ?? '',
      body: raw === '' ? undefined : JSON.parse(raw),
    })
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(JSON.stringify(body))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('No local API address')
  return {
    requests,
    url: `http://127.0.0.1:${address.port}/`,
    [Symbol.asyncDispose]: async () => {
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    },
  }
}

const noopSendDecision = (): Promise<TWriteResult> =>
  Promise.resolve({ ok: true, data: {} })

const mount = async (
  props: Readonly<{
    runId: string
    status: string
    workspace?: string
    consultStep?: string
    onConsultSent?: (mode: 'ask' | 'amend', question: string) => void
    onMessageSent?: (kind: 'steer' | 'follow_up', text: string) => void
    replaying?: readonly string[]
    standalone?: boolean
  }>,
  api?: Readonly<{ url: string }>,
): Promise<Readonly<{ container: HTMLDivElement }> & AsyncDisposable> => {
  if (api) GlobalRegistrator.register({ url: api.url })
  else GlobalRegistrator.register()
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  // biome-ignore lint/suspicious/useAwait: act's own scheduling, not an await in this body, is what flushes the render this mount triggers
  await act(async () => {
    root.render(
      createElement(RunControls, { sendDecision: noopSendDecision, ...props }),
    )
  })
  return {
    container,
    [Symbol.asyncDispose]: async () => {
      // biome-ignore lint/suspicious/useAwait: React act flushes the synchronous unmount
      await act(async () => {
        root.unmount()
      })
      container.remove()
      await GlobalRegistrator.unregister()
    },
  }
}

const shows = async (container: HTMLElement, text: string): Promise<void> => {
  const deadline = Date.now() + 2000
  while (!container.textContent?.includes(text) && Date.now() < deadline) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
    })
  }
  expect(container.textContent).toContain(text)
}

const findButton = (
  container: HTMLDivElement,
  label: string,
): HTMLButtonElement | null =>
  Array.from(container.querySelectorAll('button')).find((button) =>
    (button.textContent ?? '').includes(label),
  ) ?? null

const click = async (element: Element | null | undefined): Promise<void> => {
  expect(element).toBeTruthy()
  // biome-ignore lint/suspicious/useAwait: act's own scheduling flushes the state the click (and whatever it settles) triggers, not an await in this body
  await act(async () => {
    ;(element as HTMLElement).click()
  })
}

/**
 * Calls the `onChange` React registered on the textarea directly, the same
 * handler a real keystroke would call — dispatching a native `input` event
 * does not reach it under happy-dom + React 19 in this test environment
 * (confirmed on a minimal controlled-input component before writing these).
 */
const type = async (textarea: Element | null, value: string): Promise<void> => {
  expect(textarea).not.toBeNull()
  const propsKey = Object.keys(textarea as object).find((key) =>
    key.startsWith('__reactProps$'),
  )
  expect(propsKey).toBeDefined()
  const onChange = (textarea as unknown as Record<string, unknown>)[
    propsKey as string
  ] as Readonly<{ onChange: (event: unknown) => void }>
  // biome-ignore lint/suspicious/useAwait: act's own scheduling flushes the state update the handler triggers, not an await in this body
  await act(async () => {
    onChange.onChange({ target: { value } })
  })
}

// --- running ---------------------------------------------------------------

test(
  [
    'given RunControls for a run that is running, with no text typed',
    'when "steer now" is pressed',
    'it should show the write-something problem and never call fetch',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      { runId: 'run-r1', status: 'running' },
      api,
    )
    const { container } = mounted

    // when
    await click(findButton(container, 'steer now'))

    // then
    expect(container.textContent).toContain(
      'Write what you want to say before you steer.',
    )
    expect(api.requests).toEqual([])
  },
)

test(
  [
    'given RunControls for a run that is running, with text typed',
    'when "steer now" is pressed',
    'it should POST a steer message, call onMessageSent, and show the done banner',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(200, {})
    const sent: [string, string][] = []
    await using mounted = await mount(
      {
        runId: 'run-r2',
        status: 'running',
        onMessageSent: (kind, text) => {
          // biome-ignore lint/plugin/no-array-mutation: accumulating what this one mock receives in this one test
          sent.push([kind, text])
        },
      },
      api,
    )
    const { container } = mounted
    await type(container.querySelector('textarea'), 'steer left')

    // when
    await click(findButton(container, 'steer now'))

    // then
    await shows(
      container,
      'steering sent — it will appear in the conversation above',
    )
    expect(api.requests[0]?.body).toEqual({
      kind: 'steer',
      message: 'steer left',
      from: 'the web app',
    })
    expect(sent).toEqual([['steer', 'steer left']])
    expect(container.textContent).toContain(
      'steering sent \u2014 it will appear in the conversation above',
    )
  },
)

test(
  [
    'given RunControls for a run that is running, with text typed',
    'when "queue for after" is pressed',
    'it should POST a follow_up message and call onMessageSent',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(200, {})
    const sent: [string, string][] = []
    await using mounted = await mount(
      {
        runId: 'run-r3',
        status: 'running',
        onMessageSent: (kind, text) => {
          // biome-ignore lint/plugin/no-array-mutation: accumulating what this one mock receives in this one test
          sent.push([kind, text])
        },
      },
      api,
    )
    const { container } = mounted
    await type(container.querySelector('textarea'), 'ask it this later')

    // when
    await click(findButton(container, 'queue for after'))

    // then
    await shows(
      container,
      'queued for when it finishes — it will appear in the conversation above',
    )
    expect(api.requests[0]?.body).toMatchObject({ kind: 'follow_up' })
    expect(sent).toEqual([['follow_up', 'ask it this later']])
  },
)

for (const outcome of ['stopped', 'not_effective', 'malformed'] as const) {
  test(
    [
      `given RunControls with abort outcome ${outcome}`,
      'when abort is pressed and confirmed',
      'it should show the verified verdict rather than message delivery',
    ].join(', '),
    async () => {
      // given
      await using api = await serveApi(
        200,
        outcome === 'malformed' ? {} : { outcome, reason: 'already ended' },
      )
      await using mounted = await mount(
        { runId: 'run-r4', status: 'running' },
        api,
      )
      const { container } = mounted
      // when
      await click(findButton(container, 'abort'))
      const confirmDialog = Array.from(
        container.querySelectorAll('dialog'),
      ).find((dialog) => dialog.open)
      expect(confirmDialog?.textContent).toContain('This stops the whole run.')
      await click(
        Array.from(container.querySelectorAll('button')).find(
          (button) => button.textContent === 'abort the run',
        ),
      )
      // then
      await shows(
        container,
        outcome === 'stopped'
          ? 'the run is stopped — pick it up again when you are ready'
          : `the abort did not take effect: ${outcome === 'malformed' ? 'the server did not say what happened' : 'already ended'}`,
      )
      expect(api.requests[0]?.body).toMatchObject({ kind: 'abort' })
      expect(confirmDialog?.open).toBe(false)
      expect(container.textContent).toContain(
        outcome === 'stopped'
          ? 'the run is stopped — pick it up again when you are ready'
          : `the abort did not take effect: ${outcome === 'malformed' ? 'the server did not say what happened' : 'already ended'}`,
      )
    },
  )
}

test(
  [
    'given a stopped run',
    'when its controls are shown',
    'it should offer the same resume action as a failed run',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      {
        runId: 'stopped',
        status: 'stopped',
        consultStep: 'build',
      },
      api,
    )
    const { container } = mounted
    // when
    await click(findButton(container, 'pick it up where it stopped'))
    // then
    await shows(container, 'picked up where it stopped')
    expect(api.requests[0]?.url).toContain('/stopped/resume')
    expect(container.textContent).toContain('picked up where it stopped')
  },
)

test(
  [
    'given RunControls for a run that is running',
    'when "abort" is pressed and then cancelled',
    'it should close the dialog without ever calling fetch',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      { runId: 'run-r5', status: 'running' },
      api,
    )
    const { container } = mounted
    await click(findButton(container, 'abort'))
    const confirmDialog = Array.from(container.querySelectorAll('dialog')).find(
      (dialog) => dialog.open,
    )

    // when
    await click(
      Array.from(confirmDialog?.querySelectorAll('button') ?? []).find(
        (button) => button.textContent === 'cancel',
      ),
    )

    // then
    expect(api.requests).toEqual([])
    expect(confirmDialog?.open).toBe(false)
  },
)

// --- waiting -----------------------------------------------------------

test(
  [
    'given RunControls for a run waiting on a gate, with text typed in',
    'when "answer and continue" is pressed',
    'it should call the injected sendDecision with the answer action and the typed text',
  ].join(', '),
  async () => {
    // given
    const calls: unknown[][] = []
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      {
        runId: 'run-w1',
        status: 'waiting',
        sendDecision: (...args: unknown[]) => {
          // biome-ignore lint/plugin/no-array-mutation: accumulating what this one mock receives in this one test
          calls.push(args)
          return Promise.resolve({ ok: true, data: {} })
        },
      } as never,
      api,
    )
    const { container } = mounted
    await type(container.querySelector('textarea'), 'option B')

    // when
    await click(findButton(container, 'answer and continue'))

    // then
    await shows(container, 'answered — the run is continuing')
    expect(calls).toEqual([['run-w1', 'answer', 'option B', undefined]])
  },
)

test(
  [
    'given RunControls for a run waiting on a gate, with text typed in',
    'when "reject and send back" is pressed',
    'it should call the injected sendDecision with the reject action',
  ].join(', '),
  async () => {
    // given
    const calls: unknown[][] = []
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      {
        runId: 'run-w2',
        status: 'waiting',
        sendDecision: (...args: unknown[]) => {
          // biome-ignore lint/plugin/no-array-mutation: accumulating what this one mock receives in this one test
          calls.push(args)
          return Promise.resolve({ ok: true, data: {} })
        },
      } as never,
      api,
    )
    const { container } = mounted
    await type(container.querySelector('textarea'), 'do it differently')

    // when
    await click(findButton(container, 'reject and send back'))

    // then
    await shows(container, 'sent back — the stage will redo its work')
    expect(calls).toEqual([
      ['run-w2', 'reject', 'do it differently', undefined],
    ])
  },
)

test(
  [
    'given RunControls for a run waiting on a gate, with no text typed',
    'when "reject and send back" is pressed',
    'it should show the write-something problem rather than calling sendDecision',
  ].join(', '),
  async () => {
    // given
    const calls: unknown[][] = []
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      {
        runId: 'run-w3',
        status: 'waiting',
        sendDecision: (...args: unknown[]) => {
          // biome-ignore lint/plugin/no-array-mutation: accumulating what this one mock receives in this one test
          calls.push(args)
          return Promise.resolve({ ok: true, data: {} })
        },
      } as never,
      api,
    )
    const { container } = mounted

    // when
    await click(findButton(container, 'reject and send back'))

    // then
    expect(container.textContent).toContain(
      'Write what you want to say before you reject.',
    )
    expect(calls).toEqual([])
  },
)

// --- finished, no consult ---------------------------------------------

test(
  [
    'given RunControls for a run that has finished, with no activity to consult',
    'when it is rendered',
    'it should say only that the run has finished, disable the textarea and render no action buttons',
  ].join(', '),
  async () => {
    // given
    // when
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      { runId: 'run-f1', status: 'success' },
      api,
    )
    const { container } = mounted

    // then
    expect(container.textContent).toContain('This run has finished.')
    expect(container.querySelector('textarea')?.disabled).toBe(true)
    expect(container.querySelectorAll('.actions button').length).toBe(0)
  },
)

// --- finished, consult, not failed --------------------------------------

test(
  [
    'given RunControls for a successful run with an activity to consult, with text typed',
    'when "ask" is pressed',
    'it should POST an ask consult and call onConsultSent, and should not offer a resume button',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(200, {})
    const sent: [string, string][] = []
    await using mounted = await mount(
      {
        runId: 'run-c1',
        status: 'success',
        consultStep: 'build',
        onConsultSent: (mode, question) => {
          // biome-ignore lint/plugin/no-array-mutation: accumulating what this one mock receives in this one test
          sent.push([mode, question])
        },
      },
      api,
    )
    const { container } = mounted
    expect(findButton(container, 'pick it up where it stopped')).toBeNull()
    await type(container.querySelector('textarea'), 'why did this fail?')

    // when
    await click(
      Array.from(container.querySelectorAll('button')).find((button) =>
        (button.textContent ?? '').includes('ask'),
      ),
    )

    // then
    await shows(
      container,
      'asked — the answer appears in the conversation when it replies',
    )
    expect(api.requests[0]?.url).toBe(
      '/api/sessions/run-c1/activities/build/consult',
    )
    expect(api.requests[0]?.body).toEqual({
      mode: 'ask',
      question: 'why did this fail?',
    })
    expect(sent).toEqual([['ask', 'why did this fail?']])
  },
)

test(
  [
    'given RunControls for a successful run with an activity to consult, with no text typed',
    'when "amend this activity\'s document" is pressed',
    'it should show the write-something problem rather than calling fetch',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      {
        runId: 'run-c2',
        status: 'success',
        consultStep: 'build',
      },
      api,
    )
    const { container } = mounted

    // when
    await click(findButton(container, "amend this activity's document"))

    // then
    expect(container.textContent).toContain(
      'Write what you want to say before you amend.',
    )
    expect(api.requests).toEqual([])
  },
)

test(
  [
    'given RunControls for a successful run with an activity to consult, with text typed',
    'when "amend this activity\'s document" is pressed',
    'it should POST an amend consult and call onConsultSent',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(200, {})
    const sent: [string, string][] = []
    await using mounted = await mount(
      {
        runId: 'run-c3',
        status: 'success',
        consultStep: 'build',
        onConsultSent: (mode, question) => {
          // biome-ignore lint/plugin/no-array-mutation: accumulating what this one mock receives in this one test
          sent.push([mode, question])
        },
      },
      api,
    )
    const { container } = mounted
    await type(container.querySelector('textarea'), 'rewrite the summary')

    // when
    await click(findButton(container, "amend this activity's document"))

    // then
    await shows(
      container,
      'amending — the result appears in the conversation when it replies',
    )
    expect(sent).toEqual([['amend', 'rewrite the summary']])
  },
)

test(
  [
    'given RunControls for a successful (not failed) run, with activities to replay',
    'when "steer from here\u2026" is pressed with no text typed',
    'it should show the write-something problem and never open the steer dialog',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      {
        runId: 'run-c4',
        status: 'success',
        consultStep: 'build',
        replaying: ['plan', 'build'],
      },
      api,
    )
    const { container } = mounted

    // when
    await click(findButton(container, 'steer from here'))

    // then
    expect(container.textContent).toContain(
      'Write what you want to say before you steer.',
    )
    expect(container.querySelectorAll('dialog')[1]?.open ?? false).toBe(false)
  },
)

test(
  [
    'given RunControls for a successful run, with nothing left to replay',
    'when it is rendered',
    'it should disable "steer from here\u2026"',
  ].join(', '),
  async () => {
    // given
    // when
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      {
        runId: 'run-c5',
        status: 'success',
        consultStep: 'build',
        replaying: [],
      },
      api,
    )
    const { container } = mounted

    // then
    expect(findButton(container, 'steer from here')?.disabled).toBe(true)
  },
)

// --- finished, consult, failed -----------------------------------------

test(
  [
    'given RunControls for a failed run with an activity to consult, with no text typed',
    'when "pick it up where it stopped" is pressed',
    'it should POST a resume with an empty note and show the "nothing re-runs" banner',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      {
        runId: 'run-f2',
        status: 'fail',
        consultStep: 'build',
      },
      api,
    )
    const { container } = mounted
    expect(container.textContent).toContain(
      'Asking or amending changes a document',
    )

    // when
    await click(findButton(container, 'pick it up where it stopped'))

    // then
    await shows(container, 'nothing already green re-runs')
    expect(api.requests[0]?.url).toBe('/api/sessions/run-f2/resume')
    expect(api.requests[0]?.body).toEqual({ note: '' })
    expect(container.textContent).toContain('nothing already green re-runs')
  },
)

test(
  [
    'given RunControls for a failed run with an activity to consult, with text typed',
    'when "pick it up where it stopped" is pressed',
    'it should POST the typed text as the resume note and show the "standing instruction" banner',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      {
        runId: 'run-f3',
        status: 'fail',
        consultStep: 'build',
      },
      api,
    )
    const { container } = mounted
    await type(container.querySelector('textarea'), 'watch the flaky step')

    // when
    await click(findButton(container, 'pick it up where it stopped'))

    // then
    await shows(
      container,
      'picked up where it stopped — your note is now a standing',
    )
    expect(api.requests[0]?.body).toEqual({ note: 'watch the flaky step' })
    expect(container.textContent).toContain('standing')
  },
)

test(
  [
    'given RunControls for a failed run, with activities to replay and text typed',
    'when "steer from here\u2026" is pressed and then "overwrite" is chosen',
    'it should POST an overwrite steer and show the overwrite banner',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      {
        runId: 'run-f4',
        status: 'fail',
        consultStep: 'build',
        replaying: ['plan', 'build'],
      },
      api,
    )
    const { container } = mounted
    await type(container.querySelector('textarea'), 'fix the flaky assertion')

    // when
    await click(findButton(container, 'steer from here'))
    const dialogs = container.querySelectorAll('dialog')
    const steerDialog = Array.from(dialogs).find((dialog) => dialog.open)
    expect(steerDialog).toBeTruthy()
    await click(
      Array.from(steerDialog?.querySelectorAll('button') ?? []).find((button) =>
        button.textContent?.startsWith('overwrite'),
      ),
    )

    // then
    await shows(container, 'steering sent — these activities are running again')
    expect(api.requests[0]?.url).toBe(
      '/api/sessions/run-f4/activities/build/steer',
    )
    expect(api.requests[0]?.body).toEqual({
      target: 'overwrite',
      note: 'fix the flaky assertion',
    })
    expect(container.textContent).toContain(
      'steering sent \u2014 these activities are running again',
    )
    expect(steerDialog?.open).toBe(false)
  },
)

test(
  [
    'given RunControls for a failed run, with activities to replay and text typed',
    'when "steer from here\u2026" is pressed and then "branch" is chosen',
    'it should POST a branch steer and render a link to the new run\u2019s id the server returned',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(200, { branch_run_id: 'run-f5-branch' })
    await using mounted = await mount(
      {
        runId: 'run-f5',
        status: 'fail',
        consultStep: 'build',
        workspace: 'alpha',
        replaying: ['plan', 'build'],
      },
      api,
    )
    const { container } = mounted
    await type(container.querySelector('textarea'), 'branch it')
    await click(findButton(container, 'steer from here'))
    const steerDialog = Array.from(container.querySelectorAll('dialog')).find(
      (dialog) => dialog.open,
    )

    // when
    await click(
      Array.from(steerDialog?.querySelectorAll('button') ?? []).find((button) =>
        button.textContent?.startsWith('branch'),
      ),
    )

    // then
    await shows(container, 'branching — a new run is starting')
    expect(container.textContent).toContain(
      'branching \u2014 a new run is starting',
    )
    const link = container.querySelector('a')
    expect(link?.textContent).toContain('run-f5-branch')
    expect(link?.getAttribute('href')).toBe('#/alpha:run-f5-branch')
  },
)

test(
  [
    'given RunControls, after a steer dialog is opened',
    'when its cancel button is pressed',
    'it should close the dialog without calling fetch',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      {
        runId: 'run-f6',
        status: 'fail',
        consultStep: 'build',
        replaying: ['build'],
      },
      api,
    )
    const { container } = mounted
    await type(container.querySelector('textarea'), 'note')
    await click(findButton(container, 'steer from here'))
    const steerDialog = Array.from(container.querySelectorAll('dialog')).find(
      (dialog) => dialog.open,
    )

    // when
    await click(steerDialog?.querySelector('button'))

    // then
    expect(api.requests).toEqual([])
    expect(steerDialog?.open).toBe(false)
  },
)

// --- refusal and the token field -----------------------------------------

test(
  [
    'given RunControls, after a write is refused',
    'when the token field\u2019s save button is pressed',
    'it should write the token and replace the problem with "Token saved."',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi(401, '')
    await using mounted = await mount(
      { runId: 'run-t1', status: 'running' },
      api,
    )
    const { container } = mounted
    await type(container.querySelector('textarea'), 'steer left')
    await click(findButton(container, 'steer now'))
    await shows(
      container,
      "That token was not accepted. Paste the server's CRUST_TOKEN.",
    )
    expect(container.querySelector('input[type="password"]')).not.toBeNull()

    // when
    await type(container.querySelector('input[type="password"]'), 'new-token')
    await click(findButton(container, 'save token'))

    // then
    expect(container.textContent).toContain('Token saved. Try that again.')
  },
)

// --- standalone --------------------------------------------------------

test(
  [
    'given RunControls with standalone set to true',
    'when it is rendered',
    'it should still render its header and textarea (the standalone gutter is CSS-only)',
  ].join(', '),
  async () => {
    // given
    // when
    await using api = await serveApi(200, {})
    await using mounted = await mount(
      {
        runId: 'run-s1',
        status: 'running',
        standalone: true,
      },
      api,
    )
    const { container } = mounted

    // then
    expect(container.querySelector('section')).not.toBeNull()
    expect(container.querySelector('textarea')).not.toBeNull()
  },
)
