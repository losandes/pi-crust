import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { liveStandInPorts, standIn } from './stand-in'

test(
  [
    'given stand-in filesystem ports',
    'when answering a configured version',
    'it should write actual invocation evidence and return its exit status',
  ].join(', '),
  async () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'stand-in-boundary-'))
    const config = join(root, 'stand-in.json')
    const logPath = join(root, 'calls.jsonl')
    writeFileSync(
      config,
      JSON.stringify({ crust: '0.1.0', captures: [], responses: [], logPath }),
    )
    try {
      // when
      const result = await standIn(liveStandInPorts)([
        config,
        'crust',
        '--version',
      ])
      // then
      expect(result).toBe(0)
      expect(liveStandInPorts.readText(logPath).status).toBe('ok')
      expect(liveStandInPorts.readText(join(root, 'absent')).status).toBe(
        'error',
      )
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)
