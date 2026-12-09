import { expect, test } from 'bun:test'
import { readGuidance, type TGuidance } from './read-guidance'

const cases: readonly Readonly<{
  name: string
  text: string
  expected: TGuidance
}>[] = [
  {
    name: 'shell fence on line three',
    text: '# Heading\n\n```sh\ncrust list\n```',
    expected: {
      shellBlocks: [{ line: 4, text: 'crust list' }],
      spans: [],
      rows: [],
    },
  },
  ...['bash', 'shell', 'zsh', '', 'SH extra'].map((language) => ({
    name: `${language} shell fence`,
    text: `\`\`\`${language}\ncrust list\n\`\`\``,
    expected: {
      shellBlocks: [{ line: 2, text: 'crust list' }],
      spans: [],
      rows: [],
    },
  })),
  {
    name: 'non-shell fences',
    text: '```toml\n[lifecycles.quick]\n```\n```text\ncrust bogus\n`crust bogus`\n| [a](a.md) |\n```',
    expected: { shellBlocks: [], spans: [], rows: [] },
  },
  {
    name: 'longer fence',
    text: '````text\n```sh\ncrust bogus\n```\n````',
    expected: { shellBlocks: [], spans: [], rows: [] },
  },
  {
    name: 'tilde shell fence',
    text: '~~~sh\ncrust list\n~~~~',
    expected: {
      shellBlocks: [{ line: 2, text: 'crust list' }],
      spans: [],
      rows: [],
    },
  },
  {
    name: 'indented fence in list',
    text: '- Example\n  ```sh\n  crust list\n    crust config\n crust doctor\n  ```',
    expected: {
      shellBlocks: [
        { line: 3, text: 'crust list\n  crust config\ncrust doctor' },
      ],
      spans: [],
      rows: [],
    },
  },
  {
    name: 'unclosed shell fence',
    text: '```sh\ncrust list\ncrust doctor',
    expected: {
      shellBlocks: [{ line: 2, text: 'crust list\ncrust doctor' }],
      spans: [],
      rows: [],
    },
  },
  {
    name: 'unclosed non-shell fence',
    text: '```text\ncrust bogus',
    expected: { shellBlocks: [], spans: [], rows: [] },
  },
  {
    name: 'trimmed single and double spans',
    text: 'Here ` a ` and `b` and `` c`d ``.',
    expected: {
      shellBlocks: [],
      spans: [
        { line: 1, text: 'a' },
        { line: 1, text: 'b' },
        { line: 1, text: 'c`d' },
      ],
      rows: [],
    },
  },
  {
    name: 'local markdown row links',
    text: '| [a](cookbooks/a.md) | [b](cookbooks/b.md#part) | [c](https://example.com/c.md) | [d](image.png) |',
    expected: {
      shellBlocks: [],
      spans: [],
      rows: [{ line: 1, links: ['cookbooks/a.md', 'cookbooks/b.md'] }],
    },
  },
  {
    name: 'row with no link',
    text: '| none | here |',
    expected: { shellBlocks: [], spans: [], rows: [] },
  },
  {
    name: 'spans never cross lines',
    text: '`unfinished\nword`',
    expected: { shellBlocks: [], spans: [], rows: [] },
  },
  {
    name: 'wrong marker cannot close',
    text: '```sh\ncrust list\n~~~\n```',
    expected: {
      shellBlocks: [{ line: 2, text: 'crust list\n~~~' }],
      spans: [],
      rows: [],
    },
  },
  {
    name: 'shorter marker cannot close',
    text: '````sh\n```\n````',
    expected: { shellBlocks: [{ line: 2, text: '```' }], spans: [], rows: [] },
  },
]
for (const { name, text, expected } of cases) {
  test(
    [
      `given ${name}`,
      'when reading guidance',
      'it should return only shell blocks, spans and local routing links',
    ].join(', '),
    () => {
      // given
      const markdown = text
      // when
      const actual = readGuidance(markdown)
      // then
      expect(actual).toEqual(expected)
    },
  )
}
