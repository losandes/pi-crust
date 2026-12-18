import { expect, mock, test } from 'bun:test'
import { createRedactor, type TRedactionStore } from '@/lib/redaction'
import { createFetchHandoffFile, handoffHref } from './fetch-handoff-file'

const redactor = createRedactor({ enabled: true, home: '/Users/ada' }).forRun({
  repository_root: '/srv/app',
})
const store: TRedactionStore = {
  base: async () => redactor,
  forRun: (address) => {
    expect(address).toEqual({ runId: 'run', workspace: 'one' })
    return Promise.resolve(redactor)
  },
  remember: () => {},
}
const withResponse = async (
  body: unknown,
  status: number,
  check: (
    request: (...args: Parameters<typeof fetch>) => Promise<Response>,
  ) => Promise<void>,
) => {
  const request = mock<
    (...args: Parameters<typeof fetch>) => Promise<Response>
  >().mockResolvedValue(
    new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
    }),
  )

  await check(request)
}

test(
  [
    'given a successful fetch-handoff-file response',
    'when fetching the document with workspace identity',
    'it should return its text with home and repository paths redacted',
  ].join(', '),
  async () => {
    // given
    await withResponse('/Users/ada/x /srv/app/x', 200, async (request) => {
      // when
      const actual = await createFetchHandoffFile(store, request)(
        'run',
        'context_handoff/a b/plan.md',
        'one',
      )
      // then
      expect(actual).toBe('~/x <repo>/x')
    })
  },
)

test(
  [
    'given a document path with a context_handoff/ prefix and spaces',
    'when building its raw link with handoffHref',
    'it should drop the prefix, percent-encode each path segment and carry the workspace',
  ].join(', '),
  () => {
    // given
    // when
    // then
    expect(handoffHref('run', 'context_handoff/a b/plan.md', 'one')).toBe(
      '/api/sessions/run/handoff/a%20b/plan.md?workspace=one',
    )
  },
)

test(
  [
    'given a rejecting redaction store',
    'when fetching fetch-handoff-file',
    'it should propagate the same rejection',
  ].join(', '),
  async () => {
    // given
    const failure = new Error('health unavailable')
    const refused = {
      ...store,
      forRun: () => {
        return Promise.reject(failure)
      },
    }
    await withResponse('/Users/ada/x /srv/app/x', 200, async (request) => {
      // when, then
      await expect(
        createFetchHandoffFile(refused, request)(
          'run',
          'context_handoff/a b/plan.md',
          'one',
        ),
      ).rejects.toBe(failure)
    })
  },
)

test(
  [
    'given no recorded content',
    'when fetching fetch-handoff-file',
    'it should not ask for a redactor',
  ].join(', '),
  async () => {
    // given
    const refused = {
      ...store,
      forRun: () => {
        return Promise.reject(new Error('must not read roots'))
      },
    }
    await withResponse('', 200, async (request) => {
      // when
      const actual = await createFetchHandoffFile(refused, request)(
        'run',
        'context_handoff/a b/plan.md',
        'one',
      )
      // then
      expect(actual).toEqual('')
    })
  },
)

for (const status of [404, 500]) {
  test(
    [
      `given an API answering HTTP ${status}`,
      'when fetching a handoff document',
      `it should fail with an error naming HTTP ${status}`,
    ].join(', '),
    async () => {
      // given
      const refused = {
        ...store,
        forRun: () => {
          return Promise.reject(new Error('must not read roots'))
        },
      }
      await withResponse({}, status, async (request) => {
        // when, then
        await expect(
          createFetchHandoffFile(refused, request)(
            'run',
            'context_handoff/a b/plan.md',
            'one',
          ),
        ).rejects.toThrow(String(status))
      })
    },
  )
}
