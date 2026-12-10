import { expect, test } from 'bun:test'
import { composeSkillMessage } from './compose-skill-message.ts'
import {
  SKILL_NOT_LOADED,
  SKILL_UNREADABLE,
  submitRequest,
  TURN_START_WAIT_MS,
} from './submit-request.ts'

const fixture = (
  options: Readonly<{
    present?: boolean
    readable?: boolean
    hasUI?: boolean
    mode?: string
    starts?: boolean
    busy?: boolean
  }> = {},
) => {
  let sent: unknown[] = []
  let notices: unknown[] = []
  let warnings: string[] = []
  let paths: string[] = []
  let clock = 0
  let sleeps = 0
  let waited = false
  const skill = {
    path: '/skill/SKILL.md',
    fileText: '---\nname: pi-crust\n---\nbody',
  }
  const pi = {
    getCommands: () =>
      options.present === false
        ? [
            {
              name: 'skill:other',
              source: 'skill',
              sourceInfo: { path: '/other' },
            },
            {
              name: 'skill:pi-crust',
              source: 'extension',
              sourceInfo: { path: '/wrong' },
            },
          ]
        : [
            {
              name: 'skill:pi-crust',
              source: 'skill',
              sourceInfo: { path: skill.path },
            },
          ],
    sendUserMessage: (content: string, delivery: unknown) => {
      sent = [...sent, { content, delivery }]
    },
  }
  const handler = submitRequest({
    pi,
    readSkillFile: (path) => {
      paths = [...paths, path]
      return options.readable === false
        ? { status: 'error', error: 'skill-unreadable' }
        : { status: 'ok', data: skill.fileText }
    },
    now: () => clock,
    sleep: (ms) => {
      clock += ms
      sleeps += 1
      return Promise.resolve()
    },
    warn: (text) => {
      warnings = [...warnings, text]
    },
  })
  const ctx = {
    hasUI: options.hasUI ?? true,
    mode: options.mode ?? 'tui',
    isIdle: () => !(options.busy || (options.starts && sleeps > 0)),
    waitForIdle: async () => {
      await Promise.resolve()
      waited = true
    },
    ui: {
      notify: (message: string, type: 'warning') => {
        notices = [...notices, { message, type }]
      },
    },
  }
  return {
    handler,
    ctx,
    get sent() {
      return sent
    },
    get notices() {
      return notices
    },
    get warnings() {
      return warnings
    },
    get paths() {
      return paths
    },
    skill,
    state: () => ({ clock, sleeps, waited }),
  }
}
for (const args of [
  '  ship fix the `login` redirect for "guest" users  ',
  '',
  ' \t ',
]) {
  for (const busy of [false, true]) {
    test(
      [
        'given a loaded skill and request ' +
          JSON.stringify(args) +
          ' busy=' +
          busy,
        'when submitting',
        'it should send one unchanged skill message as steer',
      ].join(', '),
      async () => {
        // given
        const f = fixture({ busy })
        // when
        await f.handler(args, f.ctx)
        // then
        expect(f.sent).toEqual([
          {
            content: composeSkillMessage(f.skill)(args),
            delivery: { deliverAs: 'steer' },
          },
        ])
        expect(f.paths).toEqual([f.skill.path])
        expect(f.notices).toEqual([])
        if (args.trim())
          expect(
            (f.sent[0] as { content: string }).content.endsWith(args),
          ).toBe(true)
      },
    )
  }
}
for (const present of [false, true]) {
  for (const hasUI of [false, true]) {
    test(
      [
        'given ' +
          (present ? 'an unreadable' : 'no loaded') +
          ' skill and UI=' +
          hasUI,
        'when submitting',
        'it should report the problem without sending',
      ].join(', '),
      async () => {
        // given
        const f = fixture({ present, readable: false, hasUI })
        const message = present ? SKILL_UNREADABLE : SKILL_NOT_LOADED
        // when
        await f.handler('hello', f.ctx)
        // then
        expect(f.sent).toEqual([])
        expect(f.notices).toEqual(hasUI ? [{ message, type: 'warning' }] : [])
        expect(f.warnings).toEqual(hasUI ? [] : [`${message}\n`])
        expect(f.paths).toEqual(present ? [f.skill.path] : [])
      },
    )
  }
}
for (const mode of ['print', 'json', 'tui', 'rpc']) {
  for (const starts of [false, true]) {
    test(
      [
        `given mode ${mode} and turn starts=${starts}`,
        'when submitting',
        'it should wait only for a noninteractive turn',
      ].join(', '),
      async () => {
        // given
        const f = fixture({ mode, starts })
        // when
        await f.handler('hello', f.ctx)
        // then
        const waits = mode === 'print' || mode === 'json'
        expect(f.state()).toEqual({
          clock: waits ? (starts ? 10 : TURN_START_WAIT_MS) : 0,
          sleeps: waits ? (starts ? 1 : TURN_START_WAIT_MS / 10) : 0,
          waited: waits && starts,
        })
      },
    )
  }
}
