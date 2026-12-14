import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { parse } from 'smol-toml'
import { z } from 'zod'

const variantSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9-]*$/),
    defect: z.string().min(1),
    replace_section: z
      .array(
        z
          .object({
            file: z
              .string()
              .refine(
                (p) => !(isAbsolute(p) || p.split(/[\\/]/).includes('..')),
              ),
            heading: z.string().regex(/^#{1,6} .+/),
            body: z.string().min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()
export type TVariant = Readonly<z.infer<typeof variantSchema>>
export const loadVariant = (directory: string) => (name: string) =>
  safeParseSettlement(() => {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error('invalid variant name')
    const variant = variantSchema.parse(
      parse(readFileSync(join(directory, `${name}.toml`), 'utf8')),
    )
    if (variant.name !== name) throw new Error('variant filename differs')
    return variant
  })
export const replaceSection =
  (heading: string, body: string) =>
  (text: string): string => {
    // Fence tracking is stateful so heading-like examples are never mistaken for sections.
    let fence = ''
    const headings = text.split('\n').flatMap((line, index) => {
      const marker = line.match(/^\s*(`{3,}|~{3,})/)
      if (marker) {
        if (!fence) fence = marker[1] ?? ''
        else if (line.trim().startsWith(fence)) fence = ''
        return []
      }
      return !fence && /^#{1,6} /.test(line)
        ? [{ line, index, level: line.indexOf(' ') }]
        : []
    })
    const matches = headings.filter((h) => h.line === heading)
    const start = matches[0]
    if (matches.length !== 1 || !start)
      throw new Error(`heading not unique: ${heading}`)
    const end =
      headings.find((h) => h.index > start.index && h.level <= start.level)
        ?.index ?? text.split('\n').length
    const lines = text.split('\n')
    return [
      ...lines.slice(0, start.index + 1),
      '',
      body.trim(),
      '',
      ...lines.slice(end),
    ]
      .join('\n')
      .replace(/\n+$/, '\n')
  }
export const applyVariant = (variant: TVariant) => (packageDir: string) =>
  safeParseSettlement(() => {
    const root = realpathSync(packageDir)
    const preparedByPath = variant.replace_section.reduce<
      Readonly<
        Record<
          string,
          Readonly<{ path: string; baseline: string; replacement: string }>
        >
      >
    >((files, section) => {
      if (
        isAbsolute(section.file) ||
        section.file.split(/[\\/]/).includes('..')
      )
        throw new Error('unsafe variant file')
      const path = realpathSync(join(root, section.file))
      if (relative(root, path).startsWith('..'))
        throw new Error('variant file escapes package')
      const prior = files[path]
      const baseline = prior?.baseline ?? readFileSync(path, 'utf8')
      return {
        // biome-ignore lint/performance/noAccumulatingSpread: Variant declarations are small; stage replacements immutably before writing any file.
        ...files,
        [path]: {
          path,
          baseline,
          replacement: replaceSection(
            section.heading,
            section.body,
          )(prior?.replacement ?? baseline),
        },
      }
    }, {})
    const prepared = Object.values(preparedByPath)
    for (const file of prepared) {
      if (readFileSync(file.path, 'utf8') !== file.baseline)
        throw new Error(`file changed: ${file.path}`)
      writeFileSync(file.path, file.replacement)
    }
    return prepared.map((p) => p.path)
  })
