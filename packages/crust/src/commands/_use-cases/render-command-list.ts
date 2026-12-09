import type { TRunnableCommand } from '../_args/command'

export const renderCommandList = (
  docs: readonly TRunnableCommand[],
): string => {
  const width = Math.max(0, ...docs.map((doc) => doc.name.length))
  return docs
    .map((doc) => `${doc.name.padEnd(width)}  ${doc.summary}`)
    .join('\n')
}
