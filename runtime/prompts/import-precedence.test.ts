import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

for (const activity of ['identify', 'plan']) {
  test(
    [
      `given imported work in ${activity}`,
      'when the prompt states request precedence',
      'it should preserve unaddressed work while allowing the request to narrow or change it',
    ].join(', '),
    () => {
      // given
      const path = join(import.meta.dir, activity, 'user.md')

      // when
      const actual = readFileSync(path, 'utf8')

      // then
      expect(actual).toContain(
        'The request may narrow the scope of the imported work or change what it describes in other ways.',
      )
      expect(actual).toContain(
        'Where `prompt` and an imported document differ, `prompt` governs.',
      )
      expect(actual).toContain(
        'Whatever `prompt` does not address stands as the imported documents state it.',
      )
    },
  )

  test(
    [
      `given imported work in ${activity} without request text`,
      'when the prompt is read',
      'it should retain the whole imported scope',
    ].join(', '),
    () => {
      // given
      const path = join(import.meta.dir, activity, 'user.md')

      // when
      const actual = readFileSync(path, 'utf8')

      // then
      expect(actual).toContain(
        'When `prompt` states that no request text was given, nothing narrows or changes the imported work',
      )
    },
  )
}

for (const { activity, name, instructions } of [
  {
    activity: 'identify',
    name: 'Identify writes for the work the request left',
    instructions: [
      'Write no success criterion and no scenario for work `prompt` excluded.',
      "name the run's request as the reason in each entry",
    ],
  },
  {
    activity: 'plan',
    name: 'Plan leaves out excluded criteria',
    instructions: [
      'Write no requirement for work `prompt` excluded.',
      "naming the run's request as the reason, instead of citing it from a requirement",
    ],
  },
  {
    activity: 'plan',
    name: 'an identify document written in this run',
    instructions: [
      'When `identify` ran in this run, the handoff document governs, and say in `unresolved` that the copy in `prompt` differs.',
    ],
  },
  {
    activity: 'plan',
    name: 'an imported identify document',
    instructions: [
      'When the `## from import` entry lists the document, `prompt` governs',
    ],
  },
]) {
  test(
    [
      `given ${name}`,
      `when the ${activity} prompt is read`,
      'it should state the applicable scope and precedence instructions',
    ].join(', '),
    () => {
      // given
      const path = join(import.meta.dir, activity, 'user.md')

      // when
      const actual = readFileSync(path, 'utf8')

      // then
      for (const instruction of instructions) {
        expect(actual).toContain(instruction)
      }
    },
  )
}
