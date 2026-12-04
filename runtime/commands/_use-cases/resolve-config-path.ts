import { devNull } from 'node:os'
import { DEFAULT_CONFIG_PATH } from '../../lib/contracts'
import { configPathFromEnv } from '../../lib/system'
import type { TCommandPorts } from '../_args/command'
export const resolveConfigPath =
  (ports: Readonly<Pick<TCommandPorts, 'env' | 'repositoryRoot'>>) =>
  (typed: string | undefined): string =>
    typed ??
    (ports.repositoryRoot === undefined
      ? devNull
      : (configPathFromEnv(ports.env) ?? DEFAULT_CONFIG_PATH))
