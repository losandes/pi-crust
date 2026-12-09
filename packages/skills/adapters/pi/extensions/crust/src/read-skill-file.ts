import { readFileSync } from 'node:fs'

export const readSkillFile = (
  path: string,
):
  | Readonly<{ status: 'ok'; data: string }>
  | Readonly<{ status: 'error'; error: 'skill-unreadable' }> => {
  // biome-ignore lint/plugin/no-intermediate-try-catch: filesystem boundary owns unreadable-skill failures and returns the specified warning category
  try {
    return { status: 'ok', data: readFileSync(path, 'utf8') }
  } catch {
    return { status: 'error', error: 'skill-unreadable' }
  }
}
