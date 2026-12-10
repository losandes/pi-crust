import { expect, test } from 'bun:test'
import { liveEvalPorts, runEvals } from './run-evals'

test(
  [
    'given the CLI boundary ports',
    'when asked for invalid usage or an unsupported platform',
    'it should reject without resolving either model host',
  ].join(', '),
  async () => {
    // given
    const ports = { ...liveEvalPorts, platform: 'linux' }
    // when
    const invalid = await runEvals(ports)(['--not-an-option', 'value'])
    const unavailable = await runEvals(ports)(['--host', 'pi'])
    // then
    expect(invalid).toBe(2)
    expect(unavailable).toBe(1)
    expect(liveEvalPorts.now()).toBeInstanceOf(Date)
    expect(
      liveEvalPorts.which('no-such-skill-eval-program-4917'),
    ).toBeUndefined()
  },
)
