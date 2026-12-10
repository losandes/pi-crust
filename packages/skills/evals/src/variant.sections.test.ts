import { expect, test } from 'bun:test'
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyVariant } from './variant'

test(
  [
    'given two replacements in one variant file',
    'when applying both sections to the same markdown file',
    'it should retain both replacements and report the file once',
  ].join(', '),
  () => {
    // given
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'variant-sections-')))
    writeFileSync(
      join(root, 'skill.md'),
      '# Skill\n\n## First\n\noriginal first\n\n## Second\n\noriginal second\n',
    )
    try {
      // when
      const result = applyVariant({
        name: 'two-sections',
        defect: 'Both instructions are reversed.',
        replace_section: [
          { file: 'skill.md', heading: '## First', body: 'New first rule.' },
          { file: 'skill.md', heading: '## Second', body: 'New second rule.' },
        ],
      })(root)
      // then
      expect(result).toEqual({ status: 'ok', data: [join(root, 'skill.md')] })
      expect(readFileSync(join(root, 'skill.md'), 'utf8')).toBe(
        '# Skill\n\n## First\n\nNew first rule.\n\n## Second\n\nNew second rule.\n',
      )
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)
