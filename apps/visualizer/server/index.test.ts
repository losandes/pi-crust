import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { devNull } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { claimRunDirectory, sessionsDirIn } from '../../../lib/run-directories'
import { SKIP_INTEGRATION } from '../../../runtime/testing/integration'
import {
  restoreTerminal,
  silenceTerminal,
} from '../../../runtime/testing/terminal-capture'
import { RUN_REQUIRED, UNREADABLE_LISTING } from './colors.ts'
import { fixtureDbPath, insertSession } from './trace-db-fixture.test'
import { NO_RUNTIME } from './writes.ts'

test.skipIf(SKIP_INTEGRATION)(
  [
    'given an isolated visualizer with a trace and stub runtime',
    'when its read and write routes receive valid and refused requests',
    'it should serve the trace and dispatch only authorized commands',
  ].join(', '),
  async () => {
    // given
    const dbPath = fixtureDbPath()
    const root = dirname(dbPath)
    const home = join(root, 'home')
    const runtime = join(root, 'package/runtime')
    const placement = claimRunDirectory({
      dbPath,
      sessionsDir: sessionsDirIn(root),
    })('run', ['group', 'subgroup', 'repo'])
    if (placement.status === 'error') throw placement.error
    const session = placement.data
    const handoff = join(session, 'context_handoff')
    mkdirSync(runtime, { recursive: true })
    mkdirSync(handoff, { recursive: true })
    writeFileSync(
      join(runtime, 'cli.ts'),
      `import { appendFileSync, existsSync, readFileSync } from 'node:fs';
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(join(root, 'argv.jsonl'))}, JSON.stringify(args) + '\\n');
if (args[0] === 'config') {
  appendFileSync(${JSON.stringify(join(root, 'colors-calls.jsonl'))}, JSON.stringify({ args, cwd: process.cwd() }) + '\\n');
  const listing = ${JSON.stringify(join(root, 'listing.json'))};
  if (existsSync(listing)) { process.stdout.write(readFileSync(listing)); process.exit(0); }
}
process.stdout.write(args.includes('refuse') ? 'command refused' : 'stub ran');
if (args.includes('refuse')) process.exit(2)`,
    )
    const invocation = join(session, 'invocation.json')
    writeFileSync(
      invocation,
      JSON.stringify({
        command: 'run',
        argv: ['request'],
        cwd: root,
      }),
    )
    insertSession(dbPath, {
      run_id: 'run',
      status: 'fail',
      workspace_root: root,
      started_at: '2025-01-01T00:00:00Z',
    })
    insertSession(dbPath, {
      run_id: 'orphan',
      status: 'fail',
      workspace_root: join(root, 'missing'),
    })
    const repositoryRoot = join(root, 'primary')
    mkdirSync(repositoryRoot)
    insertSession(dbPath, {
      run_id: 'primary',
      repository_root: repositoryRoot,
      workspace_root: root,
    })
    insertSession(dbPath, { run_id: 'rootless' })
    const patch = {
      CRUST_DB: dbPath,
      CRUST_BE_PORT: '0',
      CRUST_UI_HOST: '127.0.0.1',
      CRUST_FE_PORT: '0',
      CRUST_TOKEN: 'fixture-token',
      CRUST_REDACT_PATHS: '',
      HOME: home,
      CRUST_MACHINE_CONFIG: join(home, 'machine'),
      CRUST_PACKAGE_CONFIG: resolve('runtime/config'),
      CRUST_HOME: dirname(runtime),
      CRUST_DATA_DIR: root,
    }
    const previous = Object.fromEntries(
      Object.keys(patch).map((key) => [key, process.env[key]]),
    )
    // biome-ignore lint/plugin/no-object-mutation: these are the isolated server's external inputs, restored in finally
    Object.assign(process.env, patch)
    silenceTerminal()
    const { server, uiServer } = await import('./index.ts')
    const origin = `http://localhost:${server.port}`
    const request = async (
      path: string,
      expected: number,
      method = 'GET',
      body?: unknown,
      token = true,
    ) => {
      const response = await fetch(`${origin}${path}`, {
        method,
        headers: {
          ...(token ? { 'x-crust-token': 'fixture-token' } : {}),
          'content-type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const text = await response.text()
      expect({
        path,
        status: response.status,
        text: response.status === expected ? '' : text,
      }).toEqual({ path, status: expected, text: '' })
      return text
    }
    try {
      // when
      expect(uiServer).toBeDefined()
      const uiOrigin = `http://127.0.0.1:${uiServer?.port}`
      expect(await (await fetch(`${uiOrigin}/api/health`)).json()).toEqual(
        await (await fetch(`${origin}/api/health`)).json(),
      )
      expect(await (await fetch(uiOrigin)).text()).toBe(
        await (await fetch(origin)).text(),
      )
      for (const path of [
        '/api/health',
        '/api/workspaces',
        '/api/themes',
        '/api/sessions',
        '/api/sessions?limit=bad&include_archived=true',
        '/api/sessions/run',
        '/api/sessions/run/events?after=0&limit=1',
        '/api/sessions/run/envelopes',
        '/api/sessions/run/gates',
        '/api/sessions/run/handoff',
        '/api/sessions/run/decision-request',
        '/api/sessions/run/agents/scout/prompts',
        '/',
      ])
        await request(path, 200)
      expect(JSON.parse(await request('/api/health', 200))).toMatchObject({
        redact_paths: true,
        home_dir: home,
      })
      const workspaces = JSON.parse(await request('/api/workspaces', 200))
      await request(
        `/api/sessions?workspace=${encodeURIComponent(workspaces[0].label)}`,
        200,
      )
      await request('/api/sessions?workspace=absent', 404)
      for (const suffix of [
        '',
        '/events',
        '/envelopes',
        '/gates',
        '/handoff',
        '/decision-request',
        '/agents/scout/prompts',
      ])
        await request(`/api/sessions/absent${suffix}`, 404)
      await request('/api/nope', 404)
      for (const suffix of [
        '/handoff',
        '/decision-request',
        '/handoff/a',
        '/agents/scout/prompts',
      ])
        await request(`/api/sessions/%2F${suffix}`, 400)
      await request('/api/sessions/run/agents/%2F/prompts', 400)
      writeFileSync(
        join(handoff, 'decision-request.md'),
        '# Decision\nProceed?\n',
      )
      mkdirSync(join(handoff, 'nested'))
      writeFileSync(join(handoff, 'nested/note.md'), '# Note\ntext\n')
      mkdirSync(join(session, 'scout/prompts'), { recursive: true })
      writeFileSync(join(session, 'scout/prompts/system.md'), 'system prompt')
      expect(
        JSON.parse(await request('/api/sessions/run/decision-request', 200))
          .markdown,
      ).toContain('Proceed?')
      expect(
        JSON.parse(await request('/api/sessions/run/handoff', 200)),
      ).toHaveLength(2)
      expect(
        await request('/api/sessions/run/handoff/nested/note.md', 200),
      ).toContain('# Note')
      await request('/api/sessions/run/handoff/missing', 404)
      await request('/api/sessions/absent/handoff/file', 404)
      await request('/api/sessions/run/handoff/%2e%2e%2foutside', 400)
      expect(
        JSON.parse(await request('/api/sessions/run/agents/scout/prompts', 200))
          .system,
      ).toBe('system prompt')
      for (const [path, valid] of [
        ['/messages', { kind: 'steer', message: 'continue', from: 'tester' }],
        ['/decision', { action: 'approve', from: 'tester' }],
        ['/resume', { note: 'continue' }],
        ['/archive', {}],
        ['/activities/scout/consult', { question: 'why?' }],
      ] as const) {
        await request(`/api/sessions/run${path}`, 401, 'POST', valid, false)
        await request(`/api/sessions/%2F${path}`, 400, 'POST', valid)
        await request(`/api/sessions/absent${path}`, 404, 'POST', valid)
        await request(`/api/sessions/run${path}`, 200, 'POST', valid)
      }
      await request('/api/sessions/run/messages', 400, 'POST', {})
      await request('/api/sessions/run/messages', 200, 'POST', {
        kind: 'follow_up',
        message: '',
      })
      expect(
        JSON.parse(
          await request('/api/sessions/run/messages', 200, 'POST', {
            kind: 'abort',
          }),
        ),
      ).toMatchObject({
        outcome: 'not_effective',
        reason: 'the run is not running — its status is fail',
      })
      expect(
        JSON.parse(
          await request('/api/sessions/run/decision', 400, 'POST', {}),
        ),
      ).toEqual({ error: 'action must be approve, answer, reject or end' })
      await request('/api/sessions/run/decision', 200, 'POST', {
        action: 'reject',
        text: 'Repair retry',
      })
      expect(
        JSON.parse(
          await request('/api/sessions/run/decision', 409, 'POST', {
            action: 'reject',
            text: 'refuse',
          }),
        ),
      ).toEqual({ error: 'command refused' })
      await request('/api/sessions/run/decision', 200, 'POST', {
        action: 'answer',
      })
      await request('/api/sessions/run/decision', 200, 'POST', {
        action: 'answer',
        text: 'Proceed.',
      })
      await request('/api/sessions/run/resume', 400, 'POST', { note: 2 })
      await request('/api/sessions/run/archive', 200, 'POST', {
        archived: false,
      })
      await request(
        '/api/sessions/run/activities/scout/consult',
        400,
        'POST',
        {},
      )
      await request('/api/sessions/run/activities/scout/consult', 200, 'POST', {
        mode: 'amend',
        question: 'fix it',
      })
      for (const suffix of ['consult']) {
        await request(
          `/api/sessions/orphan/activities/scout/${suffix}`,
          503,
          'POST',
          suffix === 'consult'
            ? { question: 'why?' }
            : { target: 'overwrite', note: 'again' },
        )
        await request(
          `/api/sessions/run/activities/%2F/${suffix}`,
          400,
          'POST',
          {},
        )
      }
      await request('/api/runs', 401, 'POST', {}, false)
      await request('/api/runs', 400, 'POST', {})
      await request('/api/runs', 400, 'POST', { workspace_root: root })
      await request('/api/runs', 400, 'POST', {
        workspace_root: root,
        lifecycle: 'sdlc',
        prompt: 'work',
        workspace: 'missing',
      })
      await request('/api/runs', 200, 'POST', {
        workspace_root: root,
        lifecycle: 'sdlc',
        prompt: 'work',
        args: ['--run-id', 'fixture', 3],
      })
      for (const [path, status] of [
        ['/api/sessions/run/messages', 400],
        ['/api/sessions/run/decision', 400],
        ['/api/sessions/run/resume', 200],
        ['/api/runs', 400],
        ['/api/sessions/run/activities/scout/consult', 400],
        ['/api/sessions/run/archive', 200],
      ] as const) {
        const malformed = await fetch(`${origin}${path}`, {
          method: 'POST',
          headers: {
            'x-crust-token': 'fixture-token',
            'content-type': 'application/json',
          },
          body: '{',
        })
        expect(malformed.status).toBe(status)
        await malformed.text()
      }
      rmSync(join(handoff, 'decision-request.md'))
      mkdirSync(join(handoff, 'decision-request.md'))
      await request('/api/sessions/run/decision-request', 500)
      rmSync(join(handoff, 'decision-request.md'), { recursive: true })
      await request('/api/sessions/run/resume', 409, 'POST', { note: 'refuse' })
      rmSync(invocation)
      await request('/api/sessions/run/resume', 200, 'POST', {})
      await request('/api/sessions/run/decision', 200, 'POST', {
        action: 'end',
        text: 'no',
      })
      // biome-ignore lint/plugin/no-object-mutation: exercise the explicit runtime refusal without launching a real command
      process.env.CRUST_HOME = join(root, 'missing-package')
      await request('/api/sessions/run/resume', 503, 'POST', {})
      await request('/api/runs', 503, 'POST', {
        workspace_root: root,
        lifecycle: 'sdlc',
        prompt: 'work',
      })
      await request('/api/sessions/run/activities/scout/consult', 503, 'POST', {
        question: 'why?',
      })
      // then
      const argv = readFileSync(join(root, 'argv.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
      expect(argv).toContainEqual([
        'message',
        'run',
        '--kind',
        'steer',
        '--',
        'continue',
      ])
      expect(argv).toContainEqual([
        'message',
        'run',
        '--kind',
        'follow-up',
        '--',
        '',
      ])
      expect(argv).toContainEqual([
        'resume',
        'run',
        '--decision',
        'approve',
        '--detach',
      ])
      expect(argv).toContainEqual([
        'resume',
        'run',
        '--decision',
        'reject',
        '--detach',
        '--',
        'Repair retry',
      ])
      expect(argv).toContainEqual([
        'resume',
        'run',
        '--decision',
        'answer',
        '--detach',
        '--',
        'Proceed.',
      ])
      expect(argv).toContainEqual([
        'resume',
        'run',
        '--detach',
        '--',
        'continue',
      ])

      // H1
      // biome-ignore lint/plugin/no-object-mutation: the fixture's external runtime input is restored in finally
      process.env.CRUST_HOME = dirname(runtime)
      const colorsPath = `/api/workspaces/${encodeURIComponent(workspaces[0].label)}/colors`
      const listingFile = join(root, 'listing.json')
      writeFileSync(
        listingFile,
        JSON.stringify([
          { key: 'activities.build.color', value: 'pink', source: 'fixture' },
          { key: 'planners.operator.color', value: 'amber', source: 'fixture' },
          {
            key: 'terminal.gh-pull-request.color',
            value: 'green',
            source: 'fixture',
          },
          { key: 'lanes.code.color', value: 'teal', source: 'fixture' },
        ]),
      )
      const colors = JSON.parse(
        await request(`${colorsPath}?run=run`, 200, 'GET', undefined, false),
      )
      // H2
      expect(colors).toEqual({
        activities: {
          build: 'pink',
          operator: 'amber',
          'gh-pull-request': 'green',
        },
        lanes: { code: 'teal' },
        problem: '',
      })
      // H3
      await request(
        `${colorsPath}?run=%20primary%20&repository=/untrusted`,
        200,
      )
      await request(`${colorsPath}?run=orphan`, 200)
      await request(`${colorsPath}?run=rootless`, 200)
      const calls = readFileSync(join(root, 'colors-calls.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
      expect(
        calls
          .slice(-3)
          .map((call) => ({ ...call, cwd: realpathSync(call.cwd) })),
      ).toEqual([
        { args: ['config', '--json'], cwd: realpathSync(repositoryRoot) },
        {
          args: ['config', '--json', '--config', devNull],
          cwd: realpathSync(root),
        },
        { args: ['config', '--json'], cwd: realpathSync(workspaces[0].root) },
      ])
      const configCalls = () =>
        readFileSync(join(root, 'argv.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
          .filter((args) => args[0] === 'config').length
      const beforeRefusals = configCalls()
      // H4
      expect(
        JSON.parse(await request('/api/workspaces/absent/colors?run=run', 404)),
      ).toEqual({ error: 'no workspace absent' })
      expect(
        JSON.parse(await request('/api/workspaces/absent/colors', 404)),
      ).toEqual({ error: 'no workspace absent' })
      // H5
      expect(
        JSON.parse(await request(`${colorsPath}?run=zzzzzzzz`, 404)),
      ).toEqual({ error: 'no session zzzzzzzz' })
      // H6
      expect(JSON.parse(await request(colorsPath, 400))).toEqual({
        error: RUN_REQUIRED,
      })
      expect(JSON.parse(await request(`${colorsPath}?run=%20`, 400))).toEqual({
        error: RUN_REQUIRED,
      })
      // H7
      expect(configCalls()).toBe(beforeRefusals)
      // H8
      rmSync(listingFile)
      expect(JSON.parse(await request(`${colorsPath}?run=run`, 200))).toEqual({
        activities: {},
        lanes: {},
        problem: UNREADABLE_LISTING,
      })
      // H9
      // biome-ignore lint/plugin/no-object-mutation: the fixture's external runtime input is restored in finally
      process.env.CRUST_HOME = join(root, 'missing-package')
      expect(JSON.parse(await request(`${colorsPath}?run=run`, 200))).toEqual({
        activities: {},
        lanes: {},
        problem: NO_RUNTIME,
      })
      // H10
      await request(`${colorsPath}?run=run`, 404, 'POST')
      // H11
      expect(spawnSync('git', ['init', '--quiet', root]).status).toBe(0)
      writeFileSync(
        join(root, 'pi-crust.toml'),
        '[activities.build]\ncolor = "lime"\n',
      )
      mkdirSync(patch.CRUST_MACHINE_CONFIG, { recursive: true })
      writeFileSync(
        join(patch.CRUST_MACHINE_CONFIG, 'crust.activities.toml'),
        '[lanes.code]\ncolor = "green"\n',
      )
      // biome-ignore lint/plugin/no-object-mutation: the fixture's external runtime input is restored in finally
      process.env.CRUST_HOME = resolve('.')
      const live = JSON.parse(await request(`${colorsPath}?run=run`, 200))
      expect(live.problem).toBe('')
      expect(live.activities.build).toBe('lime')
      const vanished = JSON.parse(
        await request(`${colorsPath}?run=orphan`, 200),
      )
      expect(vanished.problem).toBe('')
      expect(vanished.lanes.code).toBe('green')
      expect(vanished.activities.build).toBeDefined()
      expect(vanished.activities.build).not.toBe('lime')
    } finally {
      await uiServer?.stop()
      await server.stop()
      restoreTerminal()
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key]
        else {
          // biome-ignore lint/plugin: restore the external environment owned by this fixture
          process.env[key] = value
        }
      }
      rmSync(root, { recursive: true, force: true })
    }
  },
  30000,
)
