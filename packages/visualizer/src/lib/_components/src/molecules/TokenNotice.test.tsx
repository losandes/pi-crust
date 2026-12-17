import { expect, test } from 'bun:test'
import { act, createElement } from 'react'
import { TOKEN_KEY } from '@/lib/api-client'
import { mount } from '@/lib/testing/component-fixture.test'
import { TokenNotice } from './TokenNotice'

/**
 * Calls the `onChange` React registered on this input directly, the same
 * handler a real keystroke would call — dispatching a native `input` event
 * does not reach it under happy-dom + React 19 in this test environment.
 */
const typeInto = async (element: Element, value: string): Promise<void> => {
  const propsKey = Object.keys(element).find((key) =>
    key.startsWith('__reactProps$'),
  )
  expect(propsKey).toBeDefined()
  const onChange = (element as unknown as Record<string, unknown>)[
    propsKey as string
  ] as Readonly<{ onChange: (event: unknown) => void }>
  // biome-ignore lint/suspicious/useAwait: act's own scheduling flushes the state update the handler triggers, not an await in this body
  await act(async () => {
    onChange.onChange({ target: { value } })
  })
}

test(
  [
    'given TokenNotice',
    'when there is no problem to report',
    'it should render nothing',
  ].join(', '),
  async () => {
    // given
    const props = { problem: '', onSaved: () => {} }
    // when
    await using fixture = await mount(createElement(TokenNotice, props))
    const { container } = fixture

    // then
    expect(container.innerHTML).toBe('')
  },
)

test(
  [
    'given TokenNotice with a problem to report',
    'when a token is typed in and the form is submitted',
    'it should save the token to localStorage and call onSaved',
  ].join(', '),
  async () => {
    // given
    let saved = 0
    const props = {
      problem: 'That token was not accepted.',
      onSaved: () => {
        saved += 1
      },
    }
    // when
    await using fixture = await mount(createElement(TokenNotice, props))
    const { container } = fixture
    expect(container.textContent).toContain('That token was not accepted.')
    expect(container.textContent).toContain('CRUST_TOKEN=… crust observe')

    // when
    const input = container.querySelector('input')
    expect(input).not.toBeNull()
    await typeInto(input as Element, 'new-token-value')
    // biome-ignore lint/suspicious/useAwait: act's own scheduling flushes the state the submit handler triggers, not an await in this body
    await act(async () => {
      container
        .querySelector('form')
        ?.dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        )
    })

    // then
    expect(window.localStorage.getItem(TOKEN_KEY)).toBe('new-token-value')
    expect(saved).toBe(1)
  },
)
