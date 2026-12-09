import { expect, test } from 'bun:test'
import { chmodSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { layersFixture } from '../../../../testing/config-layers'
import { probeDirectory, probeFile } from './probe-path'

for (const kind of ['missing', 'beneath-file', 'file', 'directory'] as const) {
  test(
    [
      'given @SC2 a filesystem path',
      `when probing ${kind}`,
      'it should distinguish existence and kind',
    ].join(', '),
    () => {
      // given
      using f = layersFixture()
      const file = f.write('file', 'x')
      const path =
        kind === 'missing'
          ? join(f.root, 'missing')
          : kind === 'beneath-file'
            ? join(file, 'child')
            : kind === 'file'
              ? file
              : f.root
      // when
      const actual = [probeFile(path), probeDirectory(path)]
      // then
      expect(actual).toEqual(
        kind === 'file'
          ? ['readable', 'not-a-directory']
          : kind === 'directory'
            ? ['not-a-file', 'present']
            : ['absent', 'absent'],
      )
    },
  )
}
for (const kind of ['file', 'directory', 'parent'] as const) {
  test.skipIf(process.getuid?.() === 0)(
    [
      'given @SC2 mode 000',
      `when probing ${kind}`,
      'it should report permission failure',
    ].join(', '),
    () => {
      // given
      using f = layersFixture()
      const path =
        kind === 'file' ? f.write('locked', 'x') : join(f.root, 'locked')
      if (kind !== 'file') mkdirSync(path)
      chmodSync(path, 0)
      try {
        // when
        const actual = [
          probeFile(kind === 'parent' ? join(path, 'child') : path),
          probeDirectory(kind === 'parent' ? join(path, 'child') : path),
        ]
        // then
        expect(actual).toEqual(
          kind === 'file'
            ? ['unreadable', 'not-a-directory']
            : kind === 'directory'
              ? ['not-a-file', 'unlistable']
              : ['unreadable', 'unreachable'],
        )
      } finally {
        chmodSync(path, 0o700)
      }
    },
  )
}
