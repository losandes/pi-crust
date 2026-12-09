import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'

/**
 * The SHA-256 of a file's bytes, as hex.
 *
 * `undefined` when the path cannot be read as a file: it is missing, a
 * directory, or a symbolic link to either.
 */
export const contentDigest = (absolutePath: string): string | undefined => {
  const content = safeParseSettlement(() => readFileSync(absolutePath))
  return content.status === 'ok'
    ? createHash('sha256').update(content.data).digest('hex')
    : undefined
}
