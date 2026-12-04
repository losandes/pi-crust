import { expect, test } from 'bun:test'
import { runDefinition } from '../../testing/run-command'
import command from './index'

test(
  [
    'given the activity-runs definition',
    'when an undeclared flag is supplied',
    'it should refuse before running the handler',
  ].join(', '),
  async () => {
    // given — the table or definition supplies the input
    // when
    const actual = await runDefinition(command)(['--zz-not-a-flag'])
    // then
    expect(actual.code).toBe(2)
    expect(actual.warned[0]).toContain('--zz-not-a-flag')
  },
)
