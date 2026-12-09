import { expect, test } from 'bun:test'
import type { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { devNull } from 'node:os'
import { join, resolve } from 'node:path'
import {
  colorDirectory,
  currentColors,
  type TListingPlace,
  UNREADABLE_LISTING,
} from './colors.ts'
import { NO_RUNTIME, PROGRAM_EXTENSION } from './writes.ts'

type TReply = Readonly<{
  stdout?: readonly (string | Buffer)[]
  stderr?: readonly string[]
  code?: number
  error?: Error
  throws?: Error
}>
type TCall = Readonly<{
  command: string
  args: readonly string[]
  options: Readonly<Record<string, unknown>>
}>
const spawnSpy = (replies: readonly TReply[]) => {
  let calls: readonly TCall[] = []
  const spawnChild = ((
    command: string,
    args: readonly string[],
    options: Readonly<Record<string, unknown>>,
  ) => {
    const reply = replies[calls.length] ?? {}
    calls = [...calls, { command, args, options }]
    if (reply.throws) throw reply.throws
    const lifecycle = new EventEmitter()
    const child = {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      on: lifecycle.on.bind(lifecycle),
    }
    queueMicrotask(() => {
      for (const chunk of reply.stdout ?? []) child.stdout.emit('data', chunk)
      for (const chunk of reply.stderr ?? []) child.stderr.emit('data', chunk)
      if (reply.error) lifecycle.emit('error', reply.error)
      lifecycle.emit('close', reply.code)
    })
    return child
  }) as unknown as typeof spawn
  return {
    spawnChild,
    get calls() {
      return calls
    },
  }
}
const env = {
  CRUST_HOME: resolve('packages/crust'),
  PATH: 'server-path',
  FIXTURE: 'unchanged',
}
const place: TListingPlace = {
  cwd: '/recorded/repository',
  findRepository: true,
}
const record = (key: string, value?: unknown) => ({
  key,
  value,
  source: 'fixture',
})
const listing = (color: string): string =>
  JSON.stringify([record('activities.build.color', color)])
const empty = (problem: string) => ({ activities: {}, lanes: {}, problem })

test(
  [
    'given a missing runtime',
    'when colours are requested',
    'it should return the shared refusal without spawning',
  ].join(', '),
  async () => {
    // given
    const spy = spawnSpy([])
    // when
    const answer = await currentColors({
      env: { CRUST_HOME: resolve('missing-colors-package') },
      spawnChild: spy.spawnChild,
    })(place)
    // then
    expect(answer).toEqual(empty(NO_RUNTIME))
    expect(spy.calls).toHaveLength(0)
  },
)

test(
  [
    'given chunked listing records from every section and unrelated settings',
    'when colours are requested with repository discovery',
    'it should extract only named colours and preserve spawn inputs',
  ].join(', '),
  async () => {
    // given
    const stdout = JSON.stringify([
      record('activities.build.color', 'pink'),
      record('planners.operator.color', 'amber'),
      record('terminal.gh-pull-request.color', 'green'),
      record('lanes.engineer.color', 'amber'),
      record('lanes.code.color', ' teal '),
      record('defaults.color', 'red'),
      record('activities.build.model', 'model'),
      record('terminal.gh-pull-request.delivery.remote', 'origin'),
      record('lifecycles.ship.color', 'blue'),
    ])
    const spy = spawnSpy([
      { stdout: [Buffer.from(stdout.slice(0, 35)), stdout.slice(35)], code: 0 },
    ])
    // when
    const answer = await currentColors({ env, spawnChild: spy.spawnChild })(
      place,
    )
    // then
    expect(answer).toEqual({
      activities: {
        build: 'pink',
        operator: 'amber',
        'gh-pull-request': 'green',
      },
      lanes: { engineer: 'amber', code: ' teal ' },
      problem: '',
    })
    expect(spy.calls).toEqual([
      {
        command: process.execPath,
        args: [
          join(env.CRUST_HOME, 'src', `cli${PROGRAM_EXTENSION}`),
          'config',
          '--json',
        ],
        options: { cwd: place.cwd, stdio: ['ignore', 'pipe', 'pipe'], env },
      },
    ])
    expect(spy.calls[0]?.options.env).toBe(env)
  },
)

test(
  [
    'given a successful child with a standard error notice',
    'when colours are requested',
    'it should ignore the notice',
  ].join(', '),
  async () => {
    // given
    const spy = spawnSpy([
      { stdout: [listing('pink')], stderr: ['notice'], code: 0 },
    ])
    // when
    const answer = await currentColors({ env, spawnChild: spy.spawnChild })(
      place,
    )
    // then
    expect(answer).toEqual({
      activities: { build: 'pink' },
      lanes: {},
      problem: '',
    })
  },
)

test(
  [
    'given unset blank and non-string colours beside a configured activity',
    'when colours are requested',
    'it should omit survey and all other uncoloured entries',
  ].join(', '),
  async () => {
    // given
    const spy = spawnSpy([
      {
        stdout: [
          JSON.stringify([
            record('activities.survey.color', ''),
            record('activities.missing.color'),
            record('lanes.code.color', '  '),
            record('activities.number.color', 3),
            record('activities.build.color', 'pink'),
          ]),
        ],
        code: 0,
      },
    ])
    // when
    const answer = await currentColors({ env, spawnChild: spy.spawnChild })(
      place,
    )
    // then
    expect(answer).toEqual({
      activities: { build: 'pink' },
      lanes: {},
      problem: '',
    })
  },
)

test(
  [
    'given colliding activity and planner names',
    'when colours are requested',
    'it should take the later contributing colour',
  ].join(', '),
  async () => {
    // given
    const spy = spawnSpy([
      {
        stdout: [
          JSON.stringify([
            record('activities.build.color', 'pink'),
            record('planners.build.color', 'lime'),
          ]),
        ],
        code: 0,
      },
    ])
    // when
    const answer = await currentColors({ env, spawnChild: spy.spawnChild })(
      place,
    )
    // then
    expect(answer.activities).toEqual({ build: 'lime' })
  },
)

test(
  [
    'given a failed listing with valid stdout and chunked stderr',
    'when colours are requested',
    'it should return only the trimmed diagnostic',
  ].join(', '),
  async () => {
    // given
    const spy = spawnSpy([
      {
        stdout: [listing('pink')],
        stderr: ['  rejected ', 'reviewer\n'],
        code: 1,
      },
    ])
    // when
    const answer = await currentColors({ env, spawnChild: spy.spawnChild })(
      place,
    )
    // then
    expect(answer).toEqual(empty('rejected reviewer'))
  },
)

test(
  [
    'given failed children with no diagnostic',
    'when one closes with status two and one without a code',
    'it should report each fallback status',
  ].join(', '),
  async () => {
    // given
    const spy = spawnSpy([{ code: 2 }, {}])
    const ask = currentColors({ env, spawnChild: spy.spawnChild })
    // when
    const two = await ask(place)
    const missing = await ask(place)
    // then
    expect(two).toEqual(empty('crust config --json exited with status 2'))
    expect(missing).toEqual(empty('crust config --json exited with status -1'))
  },
)

test(
  [
    'given invalid JSON and invalid listing shapes',
    'when successful children print them',
    'it should return the unreadable listing reason for each',
  ].join(', '),
  async () => {
    // given
    const spy = spawnSpy(
      ['stub ran', '{}', '[{"value":"x"}]'].map((stdout) => ({
        stdout: [stdout],
        code: 0,
      })),
    )
    const ask = currentColors({ env, spawnChild: spy.spawnChild })
    // when
    const text = await ask(place)
    const object = await ask(place)
    const invalidRecord = await ask(place)
    // then
    expect([text, object, invalidRecord]).toEqual([
      empty(UNREADABLE_LISTING),
      empty(UNREADABLE_LISTING),
      empty(UNREADABLE_LISTING),
    ])
  },
)

test(
  [
    'given a throwing spawn and an error-emitting child',
    'when colours are requested',
    'it should resolve each error message without rejecting',
  ].join(', '),
  async () => {
    // given
    const spy = spawnSpy([
      { throws: new Error('cannot spawn') },
      { error: new Error('child failed') },
    ])
    const ask = currentColors({ env, spawnChild: spy.spawnChild })
    // when
    const thrown = await ask(place)
    const emitted = await ask(place)
    // then
    expect(thrown).toEqual(empty('cannot spawn'))
    expect(emitted).toEqual(empty('child failed'))
  },
)

test(
  [
    'given different listings on successive children',
    'when colours are requested twice',
    'it should spawn twice and report each current colour',
  ].join(', '),
  async () => {
    // given
    const spy = spawnSpy([
      { stdout: [listing('pink')], code: 0 },
      { stdout: [listing('lime')], code: 0 },
    ])
    const ask = currentColors({ env, spawnChild: spy.spawnChild })
    // when
    const before = await ask(place)
    const after = await ask(place)
    // then
    expect(before.activities.build).toBe('pink')
    expect(after.activities.build).toBe('lime')
    expect(spy.calls).toHaveLength(2)
  },
)

test(
  [
    'given recorded workspace and store roots',
    'when the first applicable directory policy is selected',
    'it should implement all four rows without inspecting blank roots',
  ].join(', '),
  () => {
    // given
    let checked: readonly string[] = []
    const select = colorDirectory((path) => {
      checked = [...checked, path]
      return path === '/present' || path === '/workspace'
    })
    // when
    const recorded = select({
      recorded: [undefined, '', '  ', '/gone', '/present'],
      workspace: '/workspace',
      store: '/store',
    })
    const vanished = select({
      recorded: ['/gone'],
      workspace: '/workspace',
      store: '/store',
    })
    const workspace = select({
      recorded: [undefined, ' '],
      workspace: '/workspace',
      store: '/store',
    })
    const missing = select({
      recorded: [],
      workspace: '/gone',
      store: '/store',
    })
    const blank = select({ recorded: [], workspace: ' ', store: '/store' })
    const absent = select({
      recorded: [],
      workspace: undefined,
      store: '/store',
    })
    // then
    expect(recorded).toEqual({ cwd: '/present', findRepository: true })
    expect(vanished).toEqual({ cwd: '/store', findRepository: false })
    expect(workspace).toEqual({ cwd: '/workspace', findRepository: true })
    expect([missing, blank, absent]).toEqual(
      Array.from({ length: 3 }, () => ({
        cwd: '/store',
        findRepository: false,
      })),
    )
    expect(checked).toEqual([
      '/gone',
      '/present',
      '/gone',
      '/workspace',
      '/gone',
    ])
  },
)

test(
  [
    'given repository discovery is forbidden',
    'when colours are requested in the store directory',
    'it should pass the null config path and unchanged environment',
  ].join(', '),
  async () => {
    // given
    const spy = spawnSpy([{ stdout: ['[]'], code: 0 }])
    // when
    const answer = await currentColors({ env, spawnChild: spy.spawnChild })({
      cwd: '/store',
      findRepository: false,
    })
    // then
    expect(answer).toEqual(empty(''))
    expect(spy.calls[0]?.args).toEqual([
      join(env.CRUST_HOME, 'src', `cli${PROGRAM_EXTENSION}`),
      'config',
      '--json',
      '--config',
      devNull,
    ])
    expect(spy.calls[0]?.options).toEqual({
      cwd: '/store',
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    })
    expect(spy.calls[0]?.options.env).toBe(env)
  },
)
