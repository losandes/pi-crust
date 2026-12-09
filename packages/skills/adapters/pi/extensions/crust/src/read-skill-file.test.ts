import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readSkillFile } from './read-skill-file.ts'

for (const present of [true, false]) {
  test(
    [
      `given a ${present ? 'readable' : 'missing'} skill`,
      'when reading it',
      'it should return a settlement',
    ].join(', '),
    () => {
      // given
      const dir = mkdtempSync(join(tmpdir(), 'crust-skill-'))
      try {
        const path = join(dir, 'SKILL.md')
        if (present) writeFileSync(path, 'skill body\n')
        // when
        const result = readSkillFile(path)
        // then
        expect(result).toEqual(
          present
            ? { status: 'ok', data: 'skill body\n' }
            : { status: 'error', error: 'skill-unreadable' },
        )
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )
}
