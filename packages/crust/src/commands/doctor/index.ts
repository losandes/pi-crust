import { join } from 'node:path'
import { errorMessage } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import { PACKAGE_ROOT } from '../../lib/system'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
import { configArg, dbArg } from '../_args/shared-args'
import { resolvePackageVersion } from '../_data/resolve-package-version'
import { inspectSetup } from './inspect-setup'
import { renderDoctor } from './render-doctor'

export const doctorCommand = (deps: Readonly<{ packageRoot: string }>) =>
  defineCommand({
    ...({
      name: 'doctor',
      group: 'getting started',
      summary:
        'what state this machine and repository are in: version, setup, configuration validity and the trace database location; changes nothing',
      examples: ['crust doctor', 'crust doctor --json'],
      env: [],
      repository: false,
    } as const),
    args: defineArgs({
      json: {
        kind: 'switch',
        flag: '--json',
        usage: '--json',
        description: 'Print the report as one JSON object.',
        schema: z.boolean().default(false),
      },
      config: configArg,
      db: {
        ...dbArg,
        description: 'crust.db location to report; overrides CRUST_DB',
      },
    }),
    handler: (ports) => (args) =>
      Promise.resolve(
        (() => {
          const version = resolvePackageVersion(deps.packageRoot)
          if (version.status === 'error') {
            ports.warn(
              `crust doctor: cannot read a version from ${join(deps.packageRoot, 'package.json')}: ${errorMessage(version.error)}`,
            )
            return 1
          }
          const report = inspectSetup({
            ...ports,
            ...(args.config === undefined ? {} : { config: args.config }),
            ...(args.db === undefined ? {} : { db: args.db }),
            version: version.data,
          })
          ports.say(
            args.json
              ? JSON.stringify(report, undefined, 2)
              : renderDoctor(report),
          )
          return report.config.valid ? 0 : 1
        })(),
      ),
  })

export default doctorCommand({ packageRoot: PACKAGE_ROOT })
