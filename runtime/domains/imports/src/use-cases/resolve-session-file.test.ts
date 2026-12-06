import { expect, test } from 'bun:test'
import { resolveSessionFile, sessionStoreDir } from './resolve-session-file'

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
