import { execFileSync, spawn } from 'node:child_process'
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createTracer } from '../domains/trace'
import { readTrace } from '../domains/trace/src/data/trace-reader'
import { configText } from './config-document'

export const processRows = () =>
  execFileSync('ps', ['-A', '-o', 'pid=,ppid=,pgid=,stat='], {
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
    .map((line) => {
      const [pid, ppid, pgid, state = ''] = line.trim().split(/\s+/)
      return {
        pid: Number(pid),
        ppid: Number(ppid),
        pgid: Number(pgid),
        zombie: state.startsWith('Z'),
      }
    })
export const alive = (pid: number) =>
  processRows().some((row) => row.pid === pid && !row.zombie)
export const waitFor = async (ready: () => boolean, ms = 10000) => {
  const end = Date.now() + ms
  while (!ready()) {
    if (Date.now() >= end) throw new Error('fixture precondition timed out')
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

export const stoppableRun = (
  options: Readonly<{
    first?: string
    second?: string
    task?: 'before' | 'change'
    chain?: string
    lifecycle?: 'stop-fixture'
  }> = {},
) => {
  const root = mkdtempSync(join(tmpdir(), 'crust-stop-'))
  const repo = join(root, 'repo')
  const data = join(root, 'data')
  const logs = join(root, 'logs')
  const prompts = join(root, 'prompts')
  const bin = join(root, 'bin')
  for (const dir of [repo, data, logs, prompts, bin])
    mkdirSync(dir, { recursive: true })
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repo, stdio: 'pipe' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'fixture')
  git('config', 'user.email', 'fixture@example.test')
  git('config', 'commit.gpgsign', 'false')
  git('commit', '--allow-empty', '-qm', 'fixture')
  writeFileSync(join(prompts, 'system.md'), 'Complete the fixture activity.')
  writeFileSync(join(prompts, 'user.md'), '{{prompt}}')
  const behaviours = {
    first: options.first ?? 'hang',
    second: options.second ?? 'hang',
  }
  const setBehaviours = (next: Readonly<Record<string, string>>) =>
    writeFileSync(join(root, 'behaviours.json'), JSON.stringify(next))
  setBehaviours(behaviours)
  const fake = join(bin, 'fake-pi')
  writeFileSync(
    fake,
    `#!/usr/bin/env bun
import { appendFileSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
if (process.argv.includes('--list-models')) { console.log('provider model context\\nfixture first 100K\\nfixture second 100K'); process.exit(0); }
const root = ${JSON.stringify(root)};
const model = process.argv[process.argv.indexOf('--model') + 1];
let mode = '';
process.on('SIGTERM', () => { if (mode === 'spawn-on-term') { const child = spawn('sleep', ['300'], { stdio: 'ignore' }); appendFileSync(root + '/logs/pids.log', child.pid + '\\n'); } process.exit(0); });
const input = createInterface({ input: process.stdin });
input.on('close', () => process.exit(0));
input.on('line', line => {
  const command = JSON.parse(line);
  if (command.type !== 'prompt') return;
  appendFileSync(root + '/logs/prompts.log', model + '\\n');
  mode = JSON.parse(readFileSync(root + '/behaviours.json', 'utf8'))[model];
  if (mode === 'spawn-tree') {
    const child = spawn('sh', ['-c', 'sleep 300 & echo $$ >> "$1"; echo $! >> "$1"; wait', 'fixture', root + '/logs/pids.log'], { stdio: 'ignore' });
  }
  if (mode === 'write-then-complete') { mkdirSync('notes', { recursive: true }); writeFileSync('notes/' + model + '.txt', 'done'); }
  if (mode === 'complete' || mode === 'write-then-complete') {
    console.log(JSON.stringify({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text: JSON.stringify({ status: 'success', summary: 'done', artifacts: [], notes_for_next_agent: '' }) }] } }));
    console.log(JSON.stringify({ type: 'agent_settled' }));
  }
});
`,
  )
  chmodSync(fake, 0o755)
  if (options.task) writeFileSync(join(root, 'hold'), '')
  const config = join(root, 'fixture.pi-crust.toml')
  writeFileSync(
    config,
    configText({
      defaults: { data_dir: data, protected_files: [] },
      lifecycles: [
        {
          name: 'stop-fixture',
          stages: [
            { name: 'one', activities: ['first'] },
            { name: 'two', activities: ['second'] },
          ],
        },
      ],
      activities: Object.fromEntries(
        ['first', 'second'].map((name) => [
          name,
          {
            purpose: 'Exercise stopping a live activity.',
            model: `fixture/${name}`,
            prompts,
            writes: ['notes/**'],
          },
        ]),
      ),
      ...(options.task
        ? {
            tasks: {
              [`hold-${options.task}`]: {
                when: [
                  options.task === 'before'
                    ? { before: 'second' }
                    : { on: 'change' },
                ],
                match: ['notes/**'],
                run: `echo $$ >> '${logs}/tasks.log'; while test -f '${root}/hold'; do sleep 0.1; done`,
              },
            },
          }
        : {}),
    }),
  )
  const runId = 'ab149abc'
  const env = {
    ...process.env,
    CRUST_HOME: '',
    CRUST_CONFIG: config,
    CRUST_MACHINE_CONFIG: '/nonexistent/crust-machine-config',
    CRUST_DATA_DIR: data,
    CRUST_DB: '',
    PI_PATH: fake,
  }
  const children: ReturnType<typeof spawn>[] = []
  const invoke = (command: string, args: readonly string[]) => {
    const child = spawn(
      'bun',
      [resolve('packages/crust/src/cli.ts'), command, ...args],
      {
        cwd: repo,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
    // biome-ignore lint/plugin/no-array-mutation: coordinate process handles across asynchronous launches for fixture disposal
    children.push(child)
    const output: string[] = []
    // biome-ignore lint/plugin/no-array-mutation: accumulate interleaved process events in arrival order for failure diagnostics
    child.stdout?.on('data', (chunk) => output.push(String(chunk)))
    // biome-ignore lint/plugin/no-array-mutation: accumulate interleaved process events in arrival order for failure diagnostics
    child.stderr?.on('data', (chunk) => output.push(String(chunk)))
    const exited = new Promise<number>((resolve) =>
      child.on('exit', (code, signal) =>
        resolve(code ?? (signal === 'SIGTERM' ? 143 : 137)),
      ),
    )
    return { child, exited, output }
  }
  const dbPath = join(data, 'crust.db')
  // Finish schema and WAL initialization before the CLI and readiness poller share the database.
  createTracer(dbPath, join(logs, 'bootstrap-events.jsonl')).close()
  const run = invoke('run', [
    'fixture request',
    ...(options.lifecycle
      ? ['--lifecycle', options.lifecycle]
      : ['--activities', options.chain ?? 'first']),
    '--run-id',
    runId,
    '--config',
    config,
  ])
  const log = (name: string) =>
    existsSync(join(logs, name))
      ? readFileSync(join(logs, name), 'utf8')
          .trim()
          .split('\n')
          .filter(Boolean)
      : []
  const trace = () => {
    // biome-ignore lint/plugin/no-intermediate-try-catch: the subprocess can create the database before initializing its schema; retry only that startup race
    try {
      return readTrace(dbPath, runId)
    } catch (error) {
      if (String(error).includes('no such table')) return undefined
      throw error
    }
  }
  const observed = new Set<number>()
  const remember = () => {
    const rows = processRows()
    const visit = (pid: number) =>
      rows
        .filter((row) => row.ppid === pid)
        .forEach((row) => {
          observed.add(row.pid)
          visit(row.pid)
        })
    for (const child of children) if (child.pid) visit(child.pid)
  }
  return {
    root,
    repo,
    runId,
    dbPath,
    env,
    ...run,
    log,
    trace,
    invoke,
    setBehaviours,
    observedPids: () => [...observed],
    wait: async (predicate: () => boolean) => {
      // biome-ignore lint/plugin/no-intermediate-try-catch: fixture boundary adds the subprocess output to a failed precondition
      try {
        await waitFor(predicate)
        remember()
      } catch (error) {
        throw new Error(`${String(error)}\n${run.output.join('')}`)
      }
    },
    abort: () => {
      remember()
      const session = trace()
      if (!session) throw new Error('no session')
      const dirs = execFileSync(
        'find',
        [join(data, 'sessions'), '-name', 'context_handoff'],
        { encoding: 'utf8' },
      )
        .trim()
        .split('\n')
      const dir = dirs[0]?.replace(/\/context_handoff$/, '')
      if (!dir) throw new Error('no session directory')
      appendFileSync(
        join(dir, 'inbox.jsonl'),
        `${JSON.stringify({ kind: 'abort', message: '', from: 'fixture engineer', at: new Date().toISOString() })}\n`,
      )
    },
    [Symbol.dispose]: () => {
      remember()
      const pids = [
        ...children.flatMap((child) => (child.pid ? [child.pid] : [])),
        ...observed,
        ...log('pids.log').map(Number),
        ...log('tasks.log').map(Number),
      ]
      for (const pid of pids) {
        // biome-ignore lint/plugin/no-intermediate-try-catch: disposal owns the race with a process that has already exited
        try {
          process.kill(pid, 'SIGKILL')
        } catch (error) {
          if (
            !(
              error instanceof Error &&
              'code' in error &&
              error.code === 'ESRCH'
            )
          )
            throw error
        }
      }
      rmSync(root, { recursive: true, force: true })
    },
  }
}
