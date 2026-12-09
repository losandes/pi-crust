import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { layersFixture } from '../../testing/config-layers'
import {
  configDiagnostic,
  configFaultSchema,
  probeDirectory,
  probeFile,
} from './index'

test(
  [
    'given @SC2 public config inspection exports',
    'when called on disposable paths',
    'it should expose probes and safe diagnostics',
  ].join(', '),
  () => {
    // given
    using f = layersFixture()
    // when
    const actual = [
      probeFile(join(f.root, 'missing')),
      probeDirectory(f.root),
      configDiagnostic(new Error('x')),
    ]
    // then
    expect(actual).toEqual([
      'absent',
      'present',
      'the effective configuration cannot be loaded; run crust config for the reason',
    ])
    expect(
      configFaultSchema.safeParse({ kind: 'missing', path: '/x' }).success,
    ).toBe(true)
  },
)
