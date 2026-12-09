type TStream = Readonly<{ write: (text: string, done: () => void) => unknown }>
export const flushExit =
  (
    ports: Readonly<{
      stdout: TStream
      stderr: TStream
      exit: (code: number) => unknown
    }>,
  ) =>
  async (code: number): Promise<void> => {
    const flush = (stream: TStream) =>
      new Promise<void>((resolve) => {
        stream.write('', resolve)
      })
    await flush(ports.stdout)
    await flush(ports.stderr)
    ports.exit(code)
  }
