import { expect, test } from 'bun:test'
import { basename, join } from 'node:path'
import {
  findPackageRoot,
  ownProgram,
  PACKAGE_ROOT,
  PROGRAM_EXTENSION,
  packageProgram,
  programDirFor,
  programName,
  RUNTIME_NAME,
  RUNTIME_PATH,
} from './own-package'

test(
  [
    'given nested package directories',
    'when locating a package',
    'it should choose the nearest marker and terminate at the filesystem root',
  ].join(', '),
  () => {
    // given
    const markers = ['/pkg/package.json', '/pkg/src/config/crust.config.toml']
    // when, then
    expect(
      findPackageRoot('/pkg/src/lib', (path) => markers.includes(path)),
    ).toBe('/pkg')
    expect(findPackageRoot('/pkg', (path) => markers.includes(path))).toBe(
      '/pkg',
    )
    expect(findPackageRoot('/missing', () => false)).toBeUndefined()
    expect(
      findPackageRoot('/pkg', (path) => path === markers[1]),
    ).toBeUndefined()
    expect(
      findPackageRoot(
        '/pkg/runtime/lib',
        (path) =>
          [
            '/pkg/package.json',
            '/pkg/runtime/config/crust.config.toml',
          ].includes(path),
        'runtime',
      ),
    ).toBe('/pkg')
    expect(findPackageRoot(import.meta.dirname)).toBe(PACKAGE_ROOT)
  },
)

test(
  [
    'given source and built program names',
    'when naming the current package programs',
    'it should preserve non-source paths and use the current executable',
  ].join(', '),
  () => {
    // given
    // when
    // then
    expect(PROGRAM_EXTENSION).toBe('.ts')
    expect(programDirFor('.ts')).toBe('src')
    expect(programDirFor('.js')).toBe('runtime')
    expect(ownProgram('/a/run.ts')).toBe('/a/run.ts')
    expect(ownProgram('/a/run.js')).toBe('/a/run.js')
    expect(packageProgram('cli.ts')).toBe(join(PACKAGE_ROOT, 'src/cli.ts'))
    expect(programName('/a/run.ts')).toBe('run')
    expect(programName('/a/run.js')).toBe('run')
    expect(programName('/a/other')).toBe('other')
    expect(RUNTIME_PATH).toBe(process.execPath)
    expect(RUNTIME_NAME).toBe(basename(process.execPath))
  },
)
