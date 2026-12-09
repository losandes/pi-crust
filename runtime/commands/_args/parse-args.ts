import type { TSettlement } from '@polyn/pi-crust-core/typedefs'
import type { TArgSpecs, TArgs, TDefinedArgs } from './arg-specs'
import type { TUsageError } from './command'

const failure = (
  messages: readonly string[],
): TSettlement<never, TUsageError> => ({
  status: 'error',
  error: { kind: 'usage', messages },
})
export const parseArgs =
  <T extends TArgSpecs>(args: Readonly<TDefinedArgs<T>>) =>
  (argv: readonly string[]): TSettlement<TArgs<T>, TUsageError> => {
    const entries = Object.entries(args.spec)
    const flags = entries.flatMap(([key, arg]) =>
      arg.kind === 'positional' ? [] : [[key, arg] as const],
    )
    const positionals = entries.filter(([, arg]) => arg.kind === 'positional')
    const visible = flags.flatMap(([, arg]) => (arg.hidden ? [] : [arg]))
    const candidates = [
      ...visible.filter((a) => a.kind === 'value').map((a) => a.flag),
      ...visible.filter((a) => a.kind === 'switch').map((a) => a.flag),
      ...visible.flatMap((a) => (a.short === undefined ? [] : [a.short])),
    ]
    type TRead = Readonly<{
      raw: Readonly<Record<string, unknown>>
      positional: number
      terminated: boolean
    }>
    const read = (
      index: number,
      state: TRead,
    ): TSettlement<Readonly<Record<string, unknown>>, TUsageError> => {
      const token = argv[index]
      if (token === undefined) return { status: 'ok', data: state.raw }
      if (token === '--' && !state.terminated)
        return read(index + 1, { ...state, terminated: true })
      if (token.startsWith('-') && !state.terminated) {
        const equal = token.indexOf('=')
        const name = equal < 0 ? token : token.slice(0, equal)
        const matched = flags.find(
          ([, arg]) => arg.flag === name || arg.short === name,
        )
        if (matched === undefined) {
          const near = candidates.find(
            (c) =>
              c.startsWith(name) ||
              name.startsWith(c) ||
              `${c}s` === name ||
              c === `${name}s`,
          )
          return failure([
            `unknown flag: ${name}${near === undefined ? '' : ` — did you mean ${near}?`}`,
          ])
        }
        const [key, arg] = matched
        if (arg.kind === 'switch')
          return equal < 0
            ? read(index + 1, { ...state, raw: { ...state.raw, [key]: true } })
            : failure([`${arg.flag} takes no value`])
        const next = argv[index + 1]
        const omitted =
          arg.valueOptional && (next === undefined || next.startsWith('-'))
        const value = equal >= 0 ? token.slice(equal + 1) : omitted ? '' : next
        if (value === undefined) return failure([`${arg.flag} needs a value`])
        const earlier = state.raw[key]
        return read(index + (equal >= 0 || omitted ? 1 : 2), {
          ...state,
          raw: {
            ...state.raw,
            [key]: arg.repeatable
              ? [...(Array.isArray(earlier) ? earlier : []), value]
              : value,
          },
        })
      }
      const positional = positionals[state.positional]
      if (positional === undefined)
        return failure([`unexpected argument "${token}"`])
      const [key, arg] = positional
      const previous = state.raw[key]
      return read(index + 1, {
        ...state,
        raw: {
          ...state.raw,
          [key]: typeof previous === 'string' ? `${previous} ${token}` : token,
        },
        positional:
          state.positional +
          (arg.kind === 'positional' && arg.variadic ? 0 : 1),
      })
    }
    const scanned = read(0, { raw: {}, positional: 0, terminated: false })
    if (scanned.status === 'error') return scanned
    const missing = positionals.filter(
      ([key, arg]) =>
        scanned.data[key] === undefined &&
        !arg.schema.safeParse(undefined).success,
    )
    const parsed = args.schema.safeParse(scanned.data)
    const messages = [
      ...missing.map(([, arg]) => `missing ${arg.usage}`),
      ...(parsed.success
        ? []
        : parsed.error.issues
            .filter((issue) => !missing.some(([key]) => key === issue.path[0]))
            .map((issue) => issue.message)),
    ]
    return parsed.success && messages.length === 0
      ? { status: 'ok', data: parsed.data }
      : failure(messages)
  }
