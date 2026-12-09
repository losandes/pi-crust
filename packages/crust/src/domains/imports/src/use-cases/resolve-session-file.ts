import { join, resolve } from 'node:path'
import { fail, succeed, type TSettlement } from '@polyn/pi-crust-core/typedefs'
import type { TSessionName } from '../typedefs/work-source'

export const CRUST_SESSION_ID = /^crust-[A-Za-z0-9._-]+-[0-9a-f]{4}$/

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
      runs: () => Readonly<{
        db: string
        sessionsDir: string
        directories: readonly string[]
      }>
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
    if (CRUST_SESSION_ID.test(name.value)) {
      const runs = ports.runs()
      const paths = runs.directories
        .flatMap((directory) =>
          ports
            .entries(directory)
            .filter((entry) => entry.directory)
            .flatMap((agent) => {
              const sessions = join(directory, agent.name, 'pi_sessions')
              return ports
                .entries(sessions)
                .filter(
                  (entry) =>
                    !entry.directory &&
                    entry.name.endsWith(`_${name.value}.jsonl`),
                )
                .map((entry) => join(sessions, entry.name))
            }),
        )
        .filter(ports.isFile)
        .map((path) => resolve(path))
        .toSorted()
      const searched = `Searched */pi_sessions/*_${name.value}.jsonl in the directory of every run recorded in ${runs.db}; run directories are beneath ${runs.sessionsDir}.`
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
