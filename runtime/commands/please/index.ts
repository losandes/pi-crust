import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { loadConfig } from '../../domains/config/index'
import { shellLine } from '../../domains/runs/index'
import { resolveWaitingRuns, resolveWaits } from '../../domains/trace/index'
import { packageProgram } from '../../lib/system/index'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
import { askMenuChoice, askOne, askOrder, askText } from '../_data/ask'
import { runProgram } from '../_data/run-program'
import { resolveConfigPath } from '../_use-cases/resolve-config-path'
import { askWhichRun, NEW_RUN, planNewRun, planResume } from './please-wizard'

/**
 * `crust please` — the command builder.
 *
 * Every flag this assembles can be typed by hand, and once you know them you
 * will. The problem is the cost of a half-remembered one: a lifecycle, a trust
 * level and a delivery mode are separate decisions, and getting
 * one wrong is a run you kill five minutes in. A menu makes each decision
 * visible with its options and their consequences beside it.
 *
 * It asks for a run id FIRST, because that question subsumes all the others:
 * naming a run means you are continuing one, and nothing else needs asking.
 *
 * It shows the assembled command before running it. The wizard is a way to
 * build a command, not a replacement for knowing them — seeing the line you
 * just described is how the flags become memorable.
 *
 *     crust please
 */

import { repoRoot, resolveLookupPaths } from '../../domains/workspace/index'
import { dbPathFromEnv } from '../../lib/system/index'
import {
  box,
  copyToClipboard,
  paint,
  writeLine,
} from '../../lib/terminal/index'

const DEFAULT_DB = '.pi-crust/data/crust.db'

const EXIT = { SUCCESS: 0, CANCELLED: 130 } as const

import { dispatchArgv } from './compose-request'
export const pleaseCommand = (
  deps: Readonly<{
    askOne: typeof askOne
    askText: typeof askText
    askOrder: typeof askOrder
    askMenuChoice: typeof askMenuChoice
    copy: typeof copyToClipboard
    run: typeof runProgram
  }>,
) => {
  const command = defineCommand({
    ...({
      name: 'please',
      group: 'getting started',
      summary: 'build the command by answering questions',
      examples: ['crust please'],
      env: [],
      repository: true,
    } as const),
    args: defineArgs({}),
    handler: (ports) => async (_args) => {
      // biome-ignore lint/plugin/no-intermediate-try-catch: main is the process boundary that maps wizard failures to an exit status
      try {
        const cfg = safeParseSettlement(() =>
          loadConfig(resolveConfigPath(ports)(undefined)),
        )
        const dbPath =
          cfg.status === 'ok'
            ? resolveLookupPaths(cfg.data, repoRoot()).db
            : (dbPathFromEnv(ports.env) ?? DEFAULT_DB)

        const asks = {
          askOne: deps.askOne,
          askText: deps.askText,
          askOrder: deps.askOrder,
          askMenuChoice: deps.askMenuChoice,
        }
        const which = await askWhichRun(asks)(resolveWaitingRuns(dbPath))
        if (which === undefined) {
          writeLine(paint('nothing started.', 'dim'))
          return EXIT.CANCELLED
        }

        const argv =
          which === NEW_RUN
            ? await planNewRun(asks)(resolveConfigPath(ports)(undefined))
            : await planResume(asks)(
                which,
                resolveWaits(dbPath, which).at(-1)?.kind ?? '',
              )
        if (argv === undefined) {
          writeLine(paint('nothing started.', 'dim'))
          return EXIT.CANCELLED
        }

        /*
         * Shown before it runs, always. The wizard is a way to BUILD a command, not
         * a replacement for knowing them: seeing the line you just described is how
         * the flags stop needing the wizard.
         */
        /*
         * The recipe, which is the only form there is now: nothing composes a path
         * into the stamp any more, because the runtime does not live there.
         */
        const line = shellLine(argv)
        writeLine(box('the command', [line], 'cyan'))

        /*
         * And it is offered rather than run.
         *
         * Half of what `please` is for is finding out what the flags were; that
         * half is finished by the time the line is on screen. Running it anyway
         * would make the builder unusable as a builder — and a run is expensive
         * enough that starting one nobody confirmed is the wrong default.
         */
        const go = await deps.askOne('go?', [
          {
            value: 'run',
            label: 'run it',
            detail: 'starts now, attached to this terminal',
          },
          {
            value: 'print',
            label: 'just give me the line',
            detail: 'copy it, change it, run it yourself',
          },
        ])
        if (go !== 'run') {
          const copied = await deps.copy(line)
          writeLine(`\n${line}\n`)
          writeLine(
            copied.copied
              ? paint(`copied to your clipboard (${copied.how})`, 'dim')
              : paint(`${copied.how} — select it above`, 'dim'),
          )
          return EXIT.SUCCESS
        }

        return deps.run({
          script: packageProgram('runtime/cli.ts'),
          args: dispatchArgv(argv),
          cwd: ports.cwd,
          env: ports.env,
        })
      } catch (error) {
        ports.warn(String(error))
        return 1
      }
    },
  })
  return command
}
export default pleaseCommand({
  askOne,
  askText,
  askOrder,
  askMenuChoice,
  copy: copyToClipboard,
  run: runProgram,
})
