import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import {
  findDisagreements,
  type TCommandSurface,
  type TDocument,
  type TReport,
} from './find-disagreements'

export const guidanceDocuments =
  (repositoryRoot: string) =>
  (skillsRoot: string): readonly TDocument[] => {
    const root = resolve(skillsRoot)
    const walk = (directory: string): readonly TDocument[] =>
      readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name)
        if (entry.isDirectory())
          return entry.name === 'node_modules' || path === join(root, 'evals')
            ? []
            : walk(path)
        return entry.isFile() && entry.name.endsWith('.md')
          ? [
              {
                path: relative(repositoryRoot, path).split(sep).join('/'),
                text: readFileSync(path, 'utf8'),
              },
            ]
          : []
      })
    return existsSync(root)
      ? walk(root).toSorted((a, b) => a.path.localeCompare(b.path))
      : []
  }

export const checkSkillContract =
  (
    deps: Readonly<{
      commands: readonly TCommandSurface[]
      repositoryRoot: string
    }>,
  ) =>
  (skillsRoot: string): TReport =>
    findDisagreements(deps.commands)(
      guidanceDocuments(deps.repositoryRoot)(skillsRoot),
    )
