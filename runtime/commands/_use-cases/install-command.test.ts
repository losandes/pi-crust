import { expect, test } from 'bun:test'
import { TEMPLATES } from '../../../scripts/install'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { runDefinition } from '../../testing/run-command'
import { installCommand } from './install-command'

for (const kind of ['init', 'update'] as const)
  for (const invalid of [false, true])
    test(
      [
        `given ${kind} invalid=${invalid}`,
        'when setup runs',
        'it should pass parsed setup options and preserve diagnostics',
      ].join(', '),
      async () => {
        // given
        using f = configurationFixture()
        const command = installCommand(kind)({
          templates: TEMPLATES,
          ask: () => Promise.resolve(undefined),
          home: () => f.root,
          interactive: () => false,
        })
        // when
        const result = await runDefinition(command, {
          ...f.ports,
          env: {
            ...f.ports.env,
            CRUST_SKIP_MACHINE_CONFIG: invalid ? 'invalid' : 'true',
          },
        })(kind === 'init' ? ['--yes', '--refresh', '--force'] : [])
        // then
        expect(result.code).toBe(kind === 'init' && invalid ? 2 : 0)
        if (result.code === 0)
          expect(result.said[0]).toContain('crust installed')
      },
    )
