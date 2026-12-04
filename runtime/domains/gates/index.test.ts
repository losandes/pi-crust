import { expect, test } from 'bun:test'
import {
  lastAgentRound,
  personFindingsOwed,
  personRound,
  roundRecord,
} from './index'

test(
  [
    'given an agent round followed by a person',
    'when reading the gates public API',
    'it should retain the last agent and owe the person findings',
  ].join(', '),
  () => {
    // given
    const agent = roundRecord({ round: 1, reviews: [], revise: undefined })
    const person = personRound({
      round: 2,
      text: 'Repair retry',
      from: 'alice',
      at: 'now',
    })
    // when
    const ledger = [agent, person]
    // then
    expect(personFindingsOwed(ledger)).toEqual(['Repair retry'])
    expect(lastAgentRound(ledger)).toEqual(agent)
  },
)
