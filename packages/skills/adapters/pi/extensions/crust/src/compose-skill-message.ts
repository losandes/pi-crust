import { dirname } from 'node:path'

export const composeSkillMessage =
  ({ path, fileText }: Readonly<{ path: string; fileText: string }>) =>
  (args: string): string => {
    const normalized = fileText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    const end = normalized.startsWith('---')
      ? normalized.indexOf('\n---', 3)
      : -1
    const body = (end < 0 ? normalized : normalized.slice(end + 4)).trim()
    const block = `<skill name="pi-crust" location="${path}">\nReferences are relative to ${dirname(path)}.\n\n${body}\n</skill>`
    return args.trim() ? `${block}\n\n${args}` : block
  }
