import { expect, test } from 'bun:test'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { readSnapshot, snapshotFaults, TEMPLATES } from './index'

test(
  [
    'given the public setup domain',
    'when resolving its shipped templates',
    'it should provide project files and comparable machine examples',
  ].join(', '),
  () => {
    // given
    const machine = join(TEMPLATES, 'machine/config')
    // when
    const snapshot = readSnapshot(machine)
    const faults = snapshotFaults('shipped examples')(snapshot, snapshot)
    // then
    expect(statSync(join(TEMPLATES, 'project/pi-crust.toml')).isFile()).toBe(
      true,
    )
    expect(
      statSync(join(TEMPLATES, 'project/env.pi-crust.example')).isFile(),
    ).toBe(true)
    expect(statSync(machine).isDirectory()).toBe(true)
    expect(snapshot).toBeDefined()
    expect(faults).toEqual([])
  },
)
