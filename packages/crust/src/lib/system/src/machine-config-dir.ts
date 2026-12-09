import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { machineConfigDirFromEnv, type TEnv } from './env-overrides'

/** Where machine configuration is read and setup places inert examples. */
export const machineConfigDir = (env: TEnv): string =>
  resolve(
    machineConfigDirFromEnv(env) ??
      join(env.HOME ?? homedir(), '.pi-crust/config'),
  )
