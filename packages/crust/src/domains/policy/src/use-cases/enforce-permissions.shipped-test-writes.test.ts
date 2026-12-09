import { expect, test } from 'bun:test'
import type { TRun } from '../../../../lib/contracts'
import { shippedConfig } from '../../../../testing/shipped-layer'
import { enforcePermissions } from './enforce-permissions'

for (const [activity, path, allowed] of [
  ['test', 'store_test.go', true],
  ['test', 'pkg/store/store_test.go', true],
  ['test', 'test_store.py', true],
  ['test', 'tests/test_store.py', true],
  ['test', 'tests/conftest.py', true],
  ['test', 'spec/models/user_spec.rb', true],
  ['test', 'src/test/java/FooTest.java', true],
  ['test', 'src/__tests__/a.ts', true],
  ['test', 'a.test.ts', true],
  ['test', 'src/a.test.js', true],
  ['test-tdd', 'pkg/store/store_test.go', true],
  ['test-tdd', 'tests/test_store.py', true],
  ['test-tdd', 'src/a.test.tsx', true],
  ['test-tdd', 'src/a.spec.ts', true],
  ['test', 'src/store.go', false],
  ['test', 'store.py', false],
  ['test', 'README.md', false],
] as const) {
  test(
    [
      `given @SC${allowed ? 11 : 12} the shipped ${activity} Activity`,
      `when it writes ${path}`,
      `it should ${allowed ? 'permit the test file' : 'report the non-test file as an overstep'}`,
    ].join(', '),
    () => {
      // given
      const cfg = shippedConfig()
      const agent = cfg.agents.find((entry) => entry.name === activity)
      if (agent === undefined) throw new Error(`missing ${activity}`)
      const run = {
        cfg,
        repoRoot: '/fixture',
        vcsRoot: '/fixture',
        contextHandoffDir:
          '/fixture/.pi-crust/data/sessions/abc/context_handoff',
      } as unknown as TRun
      // when
      const actual = enforcePermissions(
        run,
        agent,
        { tree: {}, head: '', committing: false },
        { tree: { [path]: 'untracked' }, head: '', history: [] },
      )
      // then
      expect(actual.overstepped).toEqual(allowed ? [] : [path])
    },
  )
}
