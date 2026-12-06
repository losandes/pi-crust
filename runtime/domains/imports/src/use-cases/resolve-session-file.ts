import { join, resolve } from 'node:path'
import { fail, succeed, type TSettlement } from '../../../../../lib/typedefs'
import type { TSessionName } from '../typedefs/work-source'

export const sessionStoreDir = (
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): string =>
  env.PI_CODING_AGENT_SESSION_DIR?.trim()
    ? env.PI_CODING_AGENT_SESSION_DIR
    : join(home, '.pi/agent/sessions')

export const resolveSessionFile =
  (
    ports: Readonly<{
      store: string
      cwd: string
      entries: (
        dir: string,
      ) => readonly Readonly<{ name: string; directory: boolean }>[]
      isFile: (path: string) => boolean
    }>,
  ) =>
  (name: TSessionName): TSettlement<string, Error> => {
    if (name.form === 'path') {
      const path = resolve(ports.cwd, name.value)
      return ports.isFile(path)
        ? succeed(path)
        : fail(
            new Error(
              `--import ${name.value}: no pi conversation file at ${path}.`,
            ),
          )
    }
    const entries = ports.entries(ports.store)
    const paths = [
      ...entries
        .filter((entry) => !entry.directory)
        .map((entry) => join(ports.store, entry.name)),
      ...entries
        .filter((entry) => entry.directory)
        .flatMap((entry) =>
          ports
            .entries(join(ports.store, entry.name))
            .filter((child) => !child.directory)
            .map((child) => join(ports.store, entry.name, child.name)),
        ),
    ]
      .filter(
        (path) =>
          path.toLowerCase().endsWith(`_${name.value.toLowerCase()}.jsonl`) &&
          ports.isFile(path),
      )
      .map((path) => resolve(path))
    const searched = `Searched ${ports.store}/*_${name.value}.jsonl and ${ports.store}/*/*_${name.value}.jsonl.`
    const [path] = paths
    return paths.length === 1 && path !== undefined
      ? succeed(path)
      : fail(
          new Error(
            paths.length === 0
              ? `--import ${name.value}: no pi conversation has that session id. ${searched}`
              : `--import ${name.value}: ${paths.length} pi conversations have that session id (${paths.join(', ')}). ${searched} Name one by its .jsonl path.`,
          ),
        )
  }
