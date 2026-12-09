import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { COMMANDS } from '../../../packages/crust/src/commands'
import { describeFinding } from './find-disagreements'
import { checkSkillContract, guidanceDocuments } from './skill-cli-contract'

const put = (root: string, path: string, text: string) => {
  const full = join(root, 'packages/skills', path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, text)
}
const cases = [
  {
    name: 'new cookbook',
    path: 'skills/x/cookbooks/new.md',
    text: '```sh\ncrust list --verbose\n```',
    finding:
      'packages/skills/skills/x/cookbooks/new.md:2: `crust list` is shown with `--verbose`, which `crust help list` does not list',
    documents: [
      'packages/skills/skills/x/SKILL.md',
      'packages/skills/skills/x/cookbooks/new.md',
    ],
  },
  {
    name: 'new host adapter guidance',
    path: 'adapters/claude-code/new.md',
    text: '`crust list --verbose`',
    finding:
      'packages/skills/adapters/claude-code/new.md:1: `crust list` is shown with `--verbose`, which `crust help list` does not list',
    documents: [
      'packages/skills/adapters/claude-code/new.md',
      'packages/skills/skills/x/SKILL.md',
    ],
  },
  {
    name: 'broken evaluation fixture',
    path: 'evals/broken.md',
    text: "```sh\ncrust ship '<request>' --no-such-flag\n```",
    finding: '',
    documents: ['packages/skills/skills/x/SKILL.md'],
  },
  {
    name: 'nested node_modules',
    path: 'skills/x/node_modules/pkg/README.md',
    text: '`crust frobnicate`',
    finding: '',
    documents: ['packages/skills/skills/x/SKILL.md'],
  },
  {
    name: 'top level node_modules',
    path: 'node_modules/pkg/README.md',
    text: '`crust frobnicate`',
    finding: '',
    documents: ['packages/skills/skills/x/SKILL.md'],
  },
  {
    name: 'non-markdown file',
    path: 'adapters/host/example.txt',
    text: '`crust frobnicate`',
    finding: '',
    documents: ['packages/skills/skills/x/SKILL.md'],
  },
  {
    name: 'nested evals outside excluded root',
    path: 'skills/x/evals/guide.md',
    text: '`crust frobnicate`',
    finding:
      'packages/skills/skills/x/evals/guide.md:1: `crust frobnicate` is not a crust command',
    documents: [
      'packages/skills/skills/x/SKILL.md',
      'packages/skills/skills/x/evals/guide.md',
    ],
  },
]
for (const { name, path, text, finding, documents } of cases) {
  test(
    [
      `given ${name} added to a temporary tree`,
      'when checking the skill contract',
      'it should discover only the guidance and report disagreements',
    ].join(', '),
    () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'skill-cli-contract-'))
      try {
        put(root, 'skills/x/SKILL.md', '# Router\n')
        put(root, path, text)
        // when
        const report = checkSkillContract({
          commands: COMMANDS,
          repositoryRoot: root,
        })(join(root, 'packages/skills'))
        // then
        expect(report.findings.map(describeFinding)).toEqual(
          finding ? [finding] : [],
        )
        expect(report.documents).toEqual(
          documents.toSorted((a, b) => a.localeCompare(b)),
        )
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}

test(
  [
    'given optional adapter guidance',
    'when a document is removed from a temporary tree',
    'it should still check the remaining guidance without requiring the removed path',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'skill-cli-contract-'))
    try {
      put(root, 'adapters/pi/prompts/crust.md', '`crust list`')
      put(root, 'skills/x/SKILL.md', '`crust config`')
      const check = checkSkillContract({
        commands: COMMANDS,
        repositoryRoot: root,
      })
      // when
      const before = check(join(root, 'packages/skills'))
      rmSync(join(root, 'packages/skills/adapters/pi/prompts/crust.md'))
      const after = check(join(root, 'packages/skills'))
      // then
      expect(before.findings).toEqual([])
      expect(after.findings).toEqual([])
      expect(before.crustCommands).toBe(2)
      expect(after.crustCommands).toBe(1)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given a missing skills root',
    'when checking guidance',
    'it should report no documents or findings',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'skill-cli-contract-'))
    try {
      // when
      const report = checkSkillContract({
        commands: COMMANDS,
        repositoryRoot: root,
      })(join(root, 'packages/skills'))
      // then
      expect(report).toEqual({
        documents: [],
        crustCommands: 0,
        standaloneFlags: 0,
        findings: [],
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given unsorted nested Markdown documents',
    'when discovering guidance',
    'it should return repository-relative sorted paths and UTF-8 content',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'skill-cli-contract-'))
    try {
      put(root, 'z.md', 'café')
      put(root, 'a/nested.md', '日本語')
      // when
      const documents = guidanceDocuments(root)(join(root, 'packages/skills'))
      // then
      expect(documents).toEqual([
        { path: 'packages/skills/a/nested.md', text: '日本語' },
        { path: 'packages/skills/z.md', text: 'café' },
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given the real skill guidance and live CLI definitions',
    'when checking their contract',
    'it should document every shown crust command and flag',
  ].join(', '),
  () => {
    // given
    const repositoryRoot = resolve(import.meta.dir, '../../..')
    // when
    const report = checkSkillContract({ commands: COMMANDS, repositoryRoot })(
      join(repositoryRoot, 'packages/skills'),
    )
    // then
    expect(report.findings.map(describeFinding)).toEqual([])
    expect(report.documents.length).toBeGreaterThan(0)
    expect(report.crustCommands).toBeGreaterThan(0)
  },
)
