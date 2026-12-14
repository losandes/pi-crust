import { expect, test } from 'bun:test'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyVariant, loadVariant, replaceSection } from './variant'

test(
  [
    'given headings inside fences',
    'when replacing a section',
    'it should retain examples and following sections',
  ].join(', '),
  () => {
    // given
    const text =
      '# Title\n\n## Rule\n\nOld\n```md\n## Rule\n```\n### Child\nold child\n## Next\nkeep\n'
    // when
    const result = replaceSection('## Rule', 'New')(text)
    // then
    expect(result).toBe('# Title\n\n## Rule\n\nNew\n\n## Next\nkeep\n')
    expect(() => replaceSection('## absent', 'new')(text)).toThrow(
      'heading not unique',
    )
    expect(() =>
      replaceSection('## Rule', 'new')('## Rule\n## Rule\n'),
    ).toThrow('heading not unique')
    expect(replaceSection('## Rule', 'new')('## Rule\nold')).toBe(
      '## Rule\n\nnew\n',
    )
  },
)
test(
  [
    'given the broken variant',
    'when applying it to a scratch skill copy',
    'it should replace the display rule without touching its source',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'skill-variant-test-'))
    const variant = loadVariant(join(import.meta.dirname, '../variants'))(
      'no-show-the-command',
    )
    try {
      cpSync(join(import.meta.dirname, '../../skills'), join(root, 'skills'), {
        recursive: true,
      })
      const before = readFileSync(
        join(root, 'skills/pi-crust/SKILL.md'),
        'utf8',
      )
      // when
      const result =
        variant.status === 'ok' ? applyVariant(variant.data)(root) : variant
      // then
      expect(result.status).toBe('ok')
      expect(
        readFileSync(join(root, 'skills/pi-crust/SKILL.md'), 'utf8'),
      ).toContain('Run every `crust` command directly.')
      expect(before).toContain('Show it before running it.')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)
for (const mode of [
  'missing',
  'toml',
  'schema',
  'filename',
  'absolute',
  'parent',
  'file-missing',
  'heading',
  'escape',
])
  test(
    [
      'given an invalid variant',
      `when applying ${mode}`,
      'it should reject it before a session',
    ].join(', '),
    () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'skill-variant-test-'))
      try {
        mkdirSync(join(root, 'pkg'))
        writeFileSync(join(root, 'outside.md'), '## Rule\nbody\n')
        writeFileSync(join(root, 'pkg/file.md'), '## Rule\nbody\n')
        symlinkSync(join(root, 'outside.md'), join(root, 'pkg/link.md'))
        const file =
          mode === 'absolute'
            ? '/file.md'
            : mode === 'parent'
              ? '../outside.md'
              : mode === 'escape'
                ? 'link.md'
                : mode === 'file-missing'
                  ? 'missing.md'
                  : 'file.md'
        if (mode !== 'missing')
          writeFileSync(
            join(root, 'bad.toml'),
            mode === 'toml'
              ? '['
              : mode === 'schema'
                ? 'name="bad"'
                : `name="${mode === 'filename' ? 'other' : 'bad'}"\ndefect="Broken rule."\n[[replace_section]]\nfile="${file}"\nheading="## ${mode === 'heading' ? 'Absent' : 'Rule'}"\nbody="new"\n`,
          )
        // when
        const loaded = loadVariant(root)('bad')
        const result =
          loaded.status === 'ok'
            ? applyVariant(loaded.data)(join(root, 'pkg'))
            : loaded
        // then
        expect(result.status).toBe('error')
        expect(loadVariant(root)('../unsafe').status).toBe('error')
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
