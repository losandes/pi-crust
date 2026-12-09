import type { TCommandPorts, TRunnableCommand } from '../commands/_args/command'
import { runDefinition } from './run-command'
export const invokeDefinition =
  (
    command: TRunnableCommand,
    ports: Readonly<Partial<TCommandPorts>> = {},
    capture: (
      result: Awaited<ReturnType<ReturnType<typeof runDefinition>>>,
    ) => void = () => {},
  ) =>
  (argv: readonly string[]) =>
    runDefinition(
      command,
      ports,
    )(argv).then((result) => {
      capture(result)
      return result.code
    })

import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configText } from './config-document'
export const configurationFixture = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'command-definition-')))
  const config = join(root, 'fixture.toml')
  writeFileSync(
    config,
    configText({
      defaults: { data_dir: root },
      activities: [
        { name: 'work', purpose: 'Perform the fixture work', prompts: '.' },
      ],
      lifecycles: ['ship', 'ship-plan', 'gh-issue', 'ship-outcome'].map(
        (name) => ({ name, stages: [{ name: 'work', serial: ['work'] }] }),
      ),
    }),
  )
  return {
    root,
    config,
    ports: {
      env: {
        CRUST_CONFIG: config,
        CRUST_MACHINE_CONFIG: join(root, 'machine'),
        CRUST_DATA_DIR: root,
      },
      cwd: root,
      repositoryRoot: root,
    },
    [Symbol.dispose]: () => rmSync(root, { recursive: true, force: true }),
  }
}
