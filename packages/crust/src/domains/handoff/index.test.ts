import { expect, test } from 'bun:test'
import { developerNote, steeringBlock } from './index'

test(
  [
    'given an instruction from a developer',
    'when built through the handoff public API',
    'it should retain the note in the prompt block',
  ].join(', '),
  () => {
    // given
    const text = developerNote({
      label: 'note',
      note: 'proceed',
      from: 'developer',
      at: 'now',
    })
    // when
    const actual = steeringBlock(text)
    // then
    expect(actual).toContain('proceed')
    expect(actual).toContain('now')
  },
)
