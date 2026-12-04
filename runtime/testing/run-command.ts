import type { TCommandPorts, TRunnableCommand } from '../commands/_args/command'
export const runDefinition =
  (command: TRunnableCommand, ports: Readonly<Partial<TCommandPorts>> = {}) =>
  async (
    argv: readonly string[],
  ): Promise<
    Readonly<{
      code: number
      said: readonly string[]
      warned: readonly string[]
    }>
  > => {
    let said: readonly string[] = []
    let warned: readonly string[] = []
    const code = await command.run({
      env: process.env,
      cwd: process.cwd(),
      repositoryRoot: process.cwd(),
      commands: [],
      ...ports,
      say: (line) => {
        said = [...said, line]
      },
      warn: (line) => {
        warned = [...warned, line]
      },
    })(argv)
    return { code, said, warned }
  }
