import { z } from 'zod'
import { configFaultSchema } from '../typedefs/config-layer'

export const configDiagnostic = (error: unknown): string => {
  const parsed = z.object({ cause: configFaultSchema }).safeParse(error)
  if (!parsed.success)
    return 'the effective configuration cannot be loaded; run crust config for the reason'
  const fault = parsed.data.cause
  switch (fault.kind) {
    case 'malformed':
      return `${fault.path}: invalid TOML at line ${fault.line}, column ${fault.column}`
    case 'unreadable':
      return `${fault.path}: cannot be read (${fault.code})`
    case 'missing':
      return `${fault.path}: configuration file not found`
    case 'invalid-settings':
      return `the merged configuration rejects: ${fault.keys.join(', ')}; run crust config for the reason`
  }
}
