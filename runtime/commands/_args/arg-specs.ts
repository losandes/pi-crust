import { z } from 'zod'
export type TFlagArgSpec = Readonly<{
  kind: 'value' | 'switch'
  flag: `--${string}`
  short?: `-${string}`
  repeatable?: true
  valueOptional?: true
  hidden?: true
  usage: string
  description: string
  schema: z.ZodType
}>
export type TPositionalArgSpec = Readonly<{
  kind: 'positional'
  variadic?: true
  usage: string
  description: string
  schema: z.ZodType
}>
export type TArgSpec = TFlagArgSpec | TPositionalArgSpec
export type TArgSpecs = Readonly<Record<string, TArgSpec>>
export const defineArgs = <const T extends TArgSpecs>(spec: T) => ({
  spec,
  schema: z.object(
    Object.fromEntries(
      Object.entries(spec).map(([key, arg]) => [
        key,
        arg.schema.describe(arg.description),
      ]),
    ) as { -readonly [K in keyof T]: T[K]['schema'] },
  ),
})
export type TDefinedArgs<T extends TArgSpecs> = ReturnType<typeof defineArgs<T>>
export type TArgs<T extends TArgSpecs> = z.infer<TDefinedArgs<T>['schema']>
