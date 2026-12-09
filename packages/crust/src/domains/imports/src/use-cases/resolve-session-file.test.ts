import { expect, test } from 'bun:test'
import { resolveSessionFile, sessionStoreDir } from './resolve-session-file'

for (const mode of [
  'unique',
  'hyphenated-agent',
  'no-runs',
  'missing',
  'outside',
  'case-mismatch',
  'not-file',
  'directory',
  'ambiguous',
] as const) {
  test(
    [
      `given SC1 SC3 SC4 ${mode} pi-crust conversation lookup`,
      'when resolving its id across recorded runs',
      'it should return only a unique exact pi_sessions file or explain the search',
    ].join(', '),
    () => {
      // given
      const id =
        mode === 'hyphenated-agent'
          ? 'crust-c739bd19-code-review-c598'
          : 'crust-458c6e45-identify-fb55'
      const agent = mode === 'hyphenated-agent' ? 'code-review' : 'identify'
      const filename = `date_${mode === 'case-mismatch' ? id.toUpperCase() : id}.jsonl`
      const first = `/data/sessions/a/${agent}/pi_sessions/${filename}`
      const second = `/data/sessions/z/other/pi_sessions/${filename}`
      const entries: Readonly<
        Record<
          string,
          readonly Readonly<{ name: string; directory: boolean }>[]
        >
      > = {
        '/data/sessions/a': [
          { name: agent, directory: true },
          { name: filename, directory: false },
        ],
        [`/data/sessions/a/${agent}/pi_sessions`]:
          mode === 'outside' || mode === 'missing'
            ? []
            : [{ name: filename, directory: mode === 'directory' }],
        [`/data/sessions/a/${agent}`]: [{ name: filename, directory: false }],
        '/data/sessions/z': [{ name: 'other', directory: true }],
        '/data/sessions/z/other/pi_sessions': [
          { name: filename, directory: false },
        ],
        '/store': [{ name: filename, directory: false }],
      }
      let calls: readonly string[] = []
      const resolve = resolveSessionFile({
        store: '/store',
        cwd: '/cwd',
        runs: () => {
          calls = [...calls, 'runs']
          return {
            db: '/data/crust.db',
            sessionsDir: '/data/sessions',
            directories:
              mode === 'no-runs'
                ? []
                : mode === 'ambiguous'
                  ? ['/data/sessions/z', '/data/sessions/a']
                  : ['/data/sessions/a'],
          }
        },
        entries: (directory) => entries[directory] ?? [],
        isFile: () => mode !== 'not-file',
      })
      // when
      const actual = resolve({ form: 'id', value: id })
      // then
      expect(calls).toEqual(['runs'])
      if (mode === 'unique' || mode === 'hyphenated-agent')
        expect(actual).toEqual({ status: 'ok', data: first })
      else {
        expect(actual.status).toBe('error')
        if (actual.status !== 'error') return
        const searched = `Searched */pi_sessions/*_${id}.jsonl in the directory of every run recorded in /data/crust.db; run directories are beneath /data/sessions.`
        expect(actual.error.message).toBe(
          mode === 'ambiguous'
            ? `--import ${id}: 2 pi conversations have that session id (${first}, ${second}). ${searched} Name one by its .jsonl path.`
            : `--import ${id}: no pi conversation has that session id. ${searched}`,
        )
      }
    },
  )
}

for (const value of [undefined, '', '  ', '/relocated']) {
  test(
    [
      `given session store setting ${value}`,
      'when choosing the store',
      'it should use only a nonblank environment setting or home',
    ].join(', '),
    () => {
      // given
      const env = { PI_CODING_AGENT_SESSION_DIR: value }
      // when
      const actual = sessionStoreDir(env, '/home')
      // then
      expect(actual).toBe(
        value === '/relocated' ? value : '/home/.pi/agent/sessions',
      )
    },
  )
}
for (const mode of [
  'flat',
  'nested',
  'uppercase',
  'missing',
  'ambiguous',
  'relative',
  'absolute',
  'missing-path',
] as const) {
  test(
    [
      `given ${mode} conversation lookup`,
      'when resolving the session',
      'it should return an absolute unique file or explain every searched location',
    ].join(', '),
    () => {
      // given
      const id = '01a23c6d-bcf2-7025-8c39-47fd910e7a2a'
      const flat = `/store/date_${id}.jsonl`
      const nested = `/store/project/date_${id}.jsonl`
      const files =
        mode === 'ambiguous'
          ? [flat, nested]
          : mode === 'nested'
            ? [nested]
            : mode === 'missing' || mode === 'missing-path'
              ? []
              : [flat, '/cwd/source.jsonl']
      const resolve = resolveSessionFile({
        store: '/store',
        cwd: '/cwd',
        runs: () => {
          throw new Error('UUID and path lookups must not list runs')
        },
        isFile: (path) => files.includes(path),
        entries: (dir) =>
          dir === '/store'
            ? [
                { name: 'project', directory: true },
                ...(files.includes(flat)
                  ? [{ name: `date_${id}.jsonl`, directory: false }]
                  : []),
              ]
            : dir === '/store/project' && files.includes(nested)
              ? [{ name: `date_${id}.jsonl`, directory: false }]
              : [],
      })
      // when
      const result = resolve(
        mode === 'relative' || mode === 'absolute' || mode === 'missing-path'
          ? {
              form: 'path',
              value: mode === 'absolute' ? '/cwd/source.jsonl' : 'source.jsonl',
            }
          : { form: 'id', value: mode === 'uppercase' ? id.toUpperCase() : id },
      )
      // then
      if (
        mode === 'missing' ||
        mode === 'ambiguous' ||
        mode === 'missing-path'
      ) {
        expect(result.status).toBe('error')
        if (result.status !== 'error') return
        if (mode === 'missing-path')
          expect(result.error.message).toBe(
            '--import source.jsonl: no pi conversation file at /cwd/source.jsonl.',
          )
        else {
          expect(result.error.message).toContain(
            `/store/*_${id}.jsonl and /store/*/*_${id}.jsonl.`,
          )
          expect(result.error.message).toContain(
            mode === 'missing'
              ? 'no pi conversation'
              : `2 pi conversations have that session id (${flat}, ${nested})`,
          )
        }
      } else
        expect(result).toEqual({
          status: 'ok',
          data:
            mode === 'nested'
              ? nested
              : mode === 'absolute' || mode === 'relative'
                ? '/cwd/source.jsonl'
                : flat,
        })
    },
  )
}
