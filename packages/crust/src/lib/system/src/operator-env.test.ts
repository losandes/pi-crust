import { expect, test } from 'bun:test'
import { operatorEnv } from './operator-env'

test(
  [
    'given the operator process environment',
    'when obtaining an environment for a child process',
    'it should retain every variable unchanged',
  ].join(', '),
  () => {
    // given
    const environment = { ...process.env }

    // when
    const actual: Readonly<Record<string, string | undefined>> = operatorEnv()

    // then
    expect(actual).toEqual(environment)
  },
)
