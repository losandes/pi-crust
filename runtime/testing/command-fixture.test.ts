import { COMMANDS } from '../commands'
import { decisionCommand } from '../commands/_use-cases/decision-command'
import { resumeCommand } from '../commands/resume'
import { steerCommand } from '../commands/steer'
import { resumeRecordedRun, type TResume } from '../domains/runs'

if (import.meta.main && process.argv[2] === '--command-fixture') {
  const [entry = '', name = '', ...argv] = process.argv.slice(3)
  const resume: TResume = (dir, attachment) =>
    resumeRecordedRun(dir, attachment, entry)
  const replacements = [
    resumeCommand({ resume }),
    steerCommand({ resume }),
    ...(['approve', 'reject', 'answer'] as const).map((verb) =>
      decisionCommand(verb)({ resume }),
    ),
  ]
  const commands = COMMANDS.map(
    (command) =>
      replacements.find((replacement) => replacement.name === command.name) ??
      command,
  )
  const command = commands.find((command) => command.name === name)
  process.exit(
    command === undefined
      ? 2
      : await command.run({
          env: process.env,
          cwd: process.cwd(),
          repositoryRoot: process.cwd(),
          say: (line) => {
            process.stdout.write(`${line}\n`)
          },
          warn: (line) => {
            process.stderr.write(`${line}\n`)
          },
          commands,
        })(argv),
  )
}
