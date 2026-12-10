import { spawn } from 'node:child_process'

export type TCrustListRun =
  | Readonly<{ outcome: 'ok'; stdout: string }>
  | Readonly<{ outcome: 'not-found' }>
  | Readonly<{ outcome: 'failed' }>
  | Readonly<{ outcome: 'timed-out' }>
export type TRunCrustList = (
  options: Readonly<{ cwd: string; timeoutMs: number }>,
) => Promise<TCrustListRun>

export const runCrustList =
  (command: string): TRunCrustList =>
  ({ cwd, timeoutMs }) =>
    new Promise<TCrustListRun>((resolve) => {
      const child = spawn(command, ['list', '--json'], {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let chunks: readonly Buffer[] = []
      child.stdout.on('data', (chunk: Buffer) => {
        chunks = [...chunks, chunk]
      })
      child.stderr.resume()
      const timer = setTimeout(() => {
        resolve({ outcome: 'timed-out' })
        child.kill('SIGKILL')
      }, timeoutMs)
      child.on('error', (error: NodeJS.ErrnoException) => {
        clearTimeout(timer)
        resolve({ outcome: error.code === 'ENOENT' ? 'not-found' : 'failed' })
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        resolve(
          code === 0
            ? { outcome: 'ok', stdout: Buffer.concat(chunks).toString('utf8') }
            : { outcome: 'failed' },
        )
      })
    }).catch((): TCrustListRun => ({ outcome: 'failed' }))
