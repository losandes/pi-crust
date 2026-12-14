import { spawn } from 'node:child_process'
import {
  safeParseSettlement,
  type TSettlement,
} from '@polyn/pi-crust-core/typedefs'

export type TProcessRequest = Readonly<{
  command: string
  args: readonly string[]
  cwd: string
  env: Readonly<Record<string, string>>
  stdin?: string
  timeoutSeconds: number
}>
export type TProcessResult = Readonly<{
  exitCode: number
  stdout: string
  stderr: string
  timedOut: boolean
  stdoutLines: readonly Readonly<{ at: number; line: string }>[]
}>
export type TRunProcess = (
  request: TProcessRequest,
) => Promise<TSettlement<TProcessResult>>
export const runProcess: TRunProcess = (request) =>
  new Promise((resolve) => {
    const child = spawn(request.command, [...request.args], {
      cwd: request.cwd,
      env: request.env,
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    // Stream framing and process lifetime are local state machines; no state escapes until close.
    let stdout = ''
    let stderr = ''
    let pending = ''
    let timedOut = false
    let stdoutLines: readonly Readonly<{ at: number; line: string }>[] = []
    const timer = setTimeout(() => {
      timedOut = true
      if (child.pid) {
        const killed = safeParseSettlement(() =>
          process.kill(-(child.pid ?? 0), 'SIGKILL'),
        )
        if (killed.status === 'error') {
          stderr += killed.error.message
          child.kill('SIGKILL')
        }
      }
    }, request.timeoutSeconds * 1000)
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString()
      stdout += text
      pending += text
      const lines = pending.split('\n')
      pending = lines.at(-1) ?? ''
      stdoutLines = [
        ...stdoutLines,
        ...lines.slice(0, -1).map((line) => ({ at: Date.now(), line })),
      ]
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    child.stdin.on('error', child.stdin.destroy.bind(child.stdin))
    child.on('error', (error) => {
      clearTimeout(timer)
      resolve({ status: 'error', error })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (pending)
        stdoutLines = [...stdoutLines, { at: Date.now(), line: pending }]
      resolve({
        status: 'ok',
        data: {
          exitCode: timedOut ? 124 : (code ?? 1),
          stdout,
          stderr,
          timedOut,
          stdoutLines,
        },
      })
    })
    child.stdin.end(request.stdin)
  })
