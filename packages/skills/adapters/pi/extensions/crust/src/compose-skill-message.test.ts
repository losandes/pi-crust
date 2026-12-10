import { expect, test } from 'bun:test'
import { composeSkillMessage } from './compose-skill-message.ts'

for (const { name, text, body } of [
  {
    name: 'frontmatter',
    text: '---\nname: pi-crust\n---\n  Instructions.  \n',
    body: 'Instructions.',
  },
  {
    name: 'BOM and CRLF',
    text: '\uFEFF---\r\nname: pi-crust\r\n---\r\n  Instructions.  \r\n',
    body: 'Instructions.',
  },
  {
    name: 'bare CR',
    text: '\uFEFF---\rname: pi-crust\r---\rInstructions.',
    body: 'Instructions.',
  },
  { name: 'no frontmatter', text: '  Instructions.\n', body: 'Instructions.' },
  {
    name: 'unclosed frontmatter',
    text: '---\nInstructions.\n',
    body: '---\nInstructions.',
  },
]) {
  test(
    [
      `given ${name}`,
      'when composing the skill',
      'it should normalize only the body',
    ].join(', '),
    () => {
      // given
      const skill = { path: '/skills/pi-crust/SKILL.md', fileText: text }
      // when
      const actual = composeSkillMessage(skill)('')
      // then
      expect(actual).toBe(
        `<skill name="pi-crust" location="${skill.path}">\nReferences are relative to /skills/pi-crust.\n\n${body}\n</skill>`,
      )
    },
  )
}
for (const args of [
  '',
  ' \n\t ',
  '  ship it  ',
  'ship fix the `login` redirect for "guest" users',
]) {
  test(
    [
      `given request ${JSON.stringify(args)}`,
      'when composing the message',
      'it should preserve nonempty arguments verbatim',
    ].join(', '),
    () => {
      // given
      const compose = composeSkillMessage({
        path: '/skill/SKILL.md',
        fileText: 'body',
      })
      // when
      const actual = compose(args)
      // then
      expect(actual).toBe(compose('') + (args.trim() ? `\n\n${args}` : ''))
    },
  )
}
