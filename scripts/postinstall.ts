import { statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { safeParseSettlement } from '../lib/typedefs'
import {
  machineConfigDir,
  PACKAGE_ROOT,
  type TEnv,
} from '../runtime/lib/system'
import { placeMachineExamples } from './machine-examples'

export type TPostinstallDeps = Readonly<{
  env: TEnv
  templates: string
  uid: number | undefined
}>

const ancestorOwner = (directory: string): number => {
  const entry = statSync(directory, { throwIfNoEntry: false })
  return entry === undefined ? ancestorOwner(dirname(directory)) : entry.uid
}

export const main = (deps: TPostinstallDeps) => (): number => {
  if (deps.env.npm_config_global !== 'true') return 0
  const directory = machineConfigDir(deps.env)
  const permitted = safeParseSettlement(
    () => deps.uid === undefined || ancestorOwner(directory) === deps.uid,
  )
  if (permitted.status === 'ok' && permitted.data)
    placeMachineExamples(join(deps.templates, 'machine/config'))(directory)
  return 0
}

const LIVE_DEPS: TPostinstallDeps = {
  env: process.env,
  templates: join(PACKAGE_ROOT, 'templates'),
  uid: process.getuid?.(),
}
if (import.meta.main) process.exit(main(LIVE_DEPS)())
