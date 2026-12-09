import { join } from 'node:path'
import { errorMessage } from '@polyn/pi-crust-core/typedefs'
import { PACKAGE_ROOT } from '../../lib/system'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
import { resolvePackageVersion } from '../_data/resolve-package-version'
export const versionCommand = (deps: Readonly<{ packageRoot: string }>) => {
  const command = defineCommand({
    ...({
      name: '--version',
      group: 'housekeeping',
      summary: 'print the pi-crust version',
      examples: ['crust --version'],
      env: [],
      repository: false,
    } as const),
    args: defineArgs({}),
    handler: (ports) => (_args) =>
      Promise.resolve(
        (() => {
          const version = resolvePackageVersion(deps.packageRoot)
          if (version.status === 'error') {
            ports.warn(
              `crust --version: cannot read a version from ${join(deps.packageRoot, 'package.json')}: ${errorMessage(version.error)}`,
            )
            return 1
          }
          ports.say(version.data)
          return 0
        })(),
      ),
  })
  return command
}
export default versionCommand({ packageRoot: PACKAGE_ROOT })
