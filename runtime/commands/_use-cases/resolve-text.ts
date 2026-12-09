import {
  safeParseSettlement,
  type TSettlement,
} from '@polyn/pi-crust-core/typedefs'
import type { TUsageError } from '../_args/command'

export const resolveText =
  (deps: Readonly<{ read: (path: string) => string }>) =>
  (
    args: Readonly<{ text: string | undefined; file: string | undefined }>,
  ): TSettlement<string, TUsageError> => {
    if (args.text !== undefined && args.file !== undefined)
      return {
        status: 'error',
        error: {
          kind: 'usage',
          messages: ['give the text as words or with --file, not both'],
        },
      }
    if (args.file === undefined)
      return { status: 'ok', data: (args.text ?? '').trim() }
    const file = args.file
    const read = safeParseSettlement(() => deps.read(file))
    return read.status === 'ok'
      ? { status: 'ok', data: read.data.trim() }
      : {
          status: 'error',
          error: {
            kind: 'usage',
            messages: [`cannot read --file ${file}: ${read.error.message}`],
          },
        }
  }
