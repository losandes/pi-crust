import { expect, test } from 'bun:test'
import { harnessProject } from './harness-project'

const paths = (hostModules: string): Record<string, readonly string[]> => {
  const project = harnessProject(hostModules) as {
    compilerOptions: { paths: Record<string, readonly string[]> }
  }
  return project.compilerOptions.paths
}

test(
  [
    'given use-cases/harness-project::harnessProject',
    "when it is given a host's module directory",
    'it should map every specifier the extensions import onto that host',
  ].join(', '),
  () => {
    // given
    const hostModules = '/pi/releases/1.1.0/node_modules'

    // when
    const actual = paths(hostModules)

    // then
    expect(actual).toEqual({
      '@earendil-works/*': [
        '/pi/releases/1.1.0/node_modules/@earendil-works/*',
      ],
      typebox: ['/pi/releases/1.1.0/node_modules/typebox'],
      'typebox/*': ['/pi/releases/1.1.0/node_modules/typebox/*'],
    })
  },
)

test(
  [
    'given use-cases/harness-project::harnessProject',
    'when the project is written out',
    'it should extend the sibling tsconfig and check only the harness directory',
  ].join(', '),
  () => {
    // given
    const hostModules = '/pi/node_modules'

    // when
    const project = harnessProject(hostModules)

    // then
    // Relative, because the file is generated beside the config it extends:
    // `types: ["bun"]` resolves from the file that declares it.
    expect(project.extends).toEqual('./tsconfig.json')
    expect(project.include).toEqual(['src/extensions'])
  },
)

test(
  [
    'given use-cases/harness-project::harnessProject',
    'when the project is written out',
    'it should turn composite off, so a file it reaches outside the include is not reported as unlisted',
  ].join(', '),
  () => {
    // given
    const hostModules = '/pi/node_modules'

    // when
    const project = harnessProject(hostModules) as {
      compilerOptions: { composite: boolean }
    }

    // then
    // Inherited as true from packages/crust/tsconfig.json, where it exists so the
    // repository root can reference that project. Here it only produces
    // TS6307 for every `domains/` and `lib/` file the extensions import.
    expect(project.compilerOptions.composite).toEqual(false)
  },
)
