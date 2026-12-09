import { expect, test } from 'bun:test'
import { COMMANDS } from '../../../packages/crust/src/commands'
import {
  describeFinding,
  findDisagreements,
  type TCommandSurface,
  type TDocument,
} from './find-disagreements'

const sh = (text: string) => `\`\`\`sh\n${text}\n\`\`\``
const inline = (text: string) => `\`${text}\``
const fixture = (text: string): readonly TDocument[] => [
  { path: 'fixture.md', text },
]
const unknown = (command: string, line: number) =>
  `fixture.md:${line}: \`crust ${command}\` is not a crust command`
const undocumented = (command: string, flag: string, line: number) =>
  `fixture.md:${line}: \`crust ${command}\` is shown with \`${flag}\`, which \`crust help ${command}\` does not list`
const badCases = [
  {
    name: 'unknown shell command',
    text: sh('crust frobnicate'),
    expected: [unknown('frobnicate', 2)],
  },
  {
    name: 'unknown inline command with a flag',
    text: inline('crust frobnicate --x'),
    expected: [unknown('frobnicate', 1)],
  },
  {
    name: 'unknown long shell flag',
    text: sh('crust prune 14d --dry-run'),
    expected: [undocumented('prune', '--dry-run', 2)],
  },
  {
    name: 'unknown inline flag',
    text: inline('crust report <run-id> --verbose'),
    expected: [undocumented('report', '--verbose', 1)],
  },
  {
    name: 'flag belonging to another command',
    text: sh("crust ship '<request>' --yes"),
    expected: [undocumented('ship', '--yes', 2)],
  },
  {
    name: 'unknown short flag',
    text: sh("crust run '<request>' -z"),
    expected: [undocumented('run', '-z', 2)],
  },
  {
    name: 'bracketed optional flag',
    text: inline('crust report <run-id> [--verbose]'),
    expected: [undocumented('report', '--verbose', 1)],
  },
  {
    name: 'hidden value flag consumes flag-like value',
    text: sh("crust operator '<request>' --activities --bogus"),
    expected: [undocumented('operator', '--activities', 2)],
  },
  {
    name: 'hidden activities flag',
    text: sh("crust operator '<request>' --activities plan,build"),
    expected: [undocumented('operator', '--activities', 2)],
  },
  {
    name: 'hidden short flag',
    text: sh("crust ship '<request>' -a plan"),
    expected: [undocumented('ship', '-a', 2)],
  },
  {
    name: 'hidden steps flag',
    text: sh("crust run '<request>' --steps"),
    expected: [undocumented('run', '--steps', 2)],
  },
  {
    name: 'unreadable shell',
    text: `# Example\n\n${sh("crust ship 'unfinished")}`,
    expected: [
      'fixture.md:4: cannot read this shell text: unclosed single quote',
    ],
  },
  {
    name: 'unreadable inline shell',
    text: inline('crust ship "unfinished'),
    expected: [
      'fixture.md:1: cannot read this shell text: unclosed double quote',
    ],
  },
  {
    name: 'unreadable generic crust command',
    text: inline('crust <command> --name "unfinished'),
    expected: [
      'fixture.md:1: cannot read this shell text: unclosed double quote',
    ],
  },
  {
    name: 'fault in a non-crust command fails whole',
    text: sh("crust frobnicate\necho 'unfinished"),
    expected: [
      'fixture.md:3: cannot read this shell text: unclosed single quote',
    ],
  },
  {
    name: 'command line within block',
    text: sh('crust list\n\ncrust frobnicate'),
    expected: [unknown('frobnicate', 4)],
  },
  {
    name: 'unknown flags do not consume next flag',
    text: inline('crust list --bogus --wrong=1'),
    expected: [
      undocumented('list', '--bogus', 1),
      undocumented('list', '--wrong', 1),
    ],
  },
]
for (const { name, text, expected } of badCases) {
  test(
    [
      `given ${name}`,
      'when compared with the live registry',
      'it should describe every disagreement at its passage',
    ].join(', '),
    () => {
      // given
      const documents = fixture(text)
      // when
      const report = findDisagreements(COMMANDS)(documents)
      // then
      expect(report.findings.map(describeFinding)).toEqual(expected)
    },
  )
}

const goodCases = [
  sh('crust resume <run-id> --decision end'),
  sh("crust run '<request>' --lifecycle <lifecycle-name> &"),
  sh("crust ship 'add a --verbose option to the importer'"),
  sh(`crust run "$(cat <<'REQUEST'
<request>
REQUEST
)" --lifecycle <lifecycle-name>`),
  inline('crust --version'),
  inline('crust tail'),
  inline('crust'),
  sh('npm install -g @polyn/pi-crust'),
  inline('command -v crust'),
  '```toml\n[lifecycles.quick]\ncrust bogus --x\n```',
  inline('crust.config.toml'),
  inline('ship add rate limiting'),
  sh("crust run '<request>' -l ship"),
  sh("crust run '<request>' --name '--draft'"),
  sh("crust run '<request>' --lifecycle=ship"),
  sh('crust run -- --not-a-flag'),
  sh('CRUST_HOME=../wip/packages/crust crust list --json'),
  inline('X=1 crust list'),
  inline('crust <command> --json'),
  inline('crust [command] [--json]'),
  sh('ONLY=assignment'),
  inline('--import <source>'),
  inline('[--json=true]'),
]
for (const text of goodCases) {
  test(
    [
      `given legitimate guidance ${JSON.stringify(text)}`,
      'when compared with the live registry',
      'it should produce no finding',
    ].join(', '),
    () => {
      // given
      const documents = fixture(text)
      // when
      const report = findDisagreements(COMMANDS)(documents)
      // then
      expect(report.findings.map(describeFinding)).toEqual([])
    },
  )
}

const router = (
  names: readonly string[],
  link = 'cookbooks/housekeeping.md',
): TDocument => ({
  path: 'skills/x/SKILL.md',
  text: `| [cookbook](${link}) | ${names.map((name) => inline(`crust ${name}`)).join(', ')} |`,
})
const standaloneCases = [
  {
    names: ['update', 'prune'],
    flag: '--older-than <age>',
    consulted: ['prune', 'update'],
  },
  { names: ['config'], flag: '--import <source>', consulted: ['config'] },
]
for (const { names, flag, consulted } of standaloneCases) {
  test(
    [
      `given routing to ${names.join(' and ')} and standalone ${flag}`,
      'when compared with the live registry',
      'it should consult routed commands in registry order',
    ].join(', '),
    () => {
      // given
      const documents = [
        router(names),
        { path: 'skills/x/cookbooks/housekeeping.md', text: inline(flag) },
      ]
      // when
      const report = findDisagreements(COMMANDS)(documents)
      // then
      expect(report.findings.map(describeFinding)).toEqual([
        `skills/x/cookbooks/housekeeping.md:1: \`${flag.split(' ')[0]}\` is shown without a command, and \`crust help\` does not list it for any of: ${consulted.join(', ')}`,
      ])
    },
  )
}
for (const text of [inline('crust <command> --no-such-flag')]) {
  test(
    [
      `given an explicitly crust-owned flag in ${text}`,
      'when compared with the live registry',
      'it should consult every command',
    ].join(', '),
    () => {
      // given
      const documents = fixture(text)
      // when
      const report = findDisagreements(COMMANDS)(documents)
      // then
      expect(report.findings.map(describeFinding)).toEqual([
        `fixture.md:1: \`--no-such-flag\` is shown without a command, and \`crust help\` does not list it for any of: ${COMMANDS.map((command) => command.name).join(', ')}`,
      ])
    },
  )
}

test(
  [
    'given housekeeping flags documented by its routed commands',
    'when compared with the live registry',
    'it should accept both the value flag and the switch',
  ].join(', '),
  () => {
    // given
    const documents = [
      router(['update', 'prune']),
      {
        path: 'skills/x/cookbooks/housekeeping.md',
        text: '`--tree <working-tree>` and `--yes`',
      },
    ]
    // when
    const report = findDisagreements(COMMANDS)(documents)
    // then
    expect(report.findings).toEqual([])
    expect(report.standaloneFlags).toBe(2)
  },
)

const adapterCases = [
  {
    name: 'Claude Code guidance with an unattributed inline flag',
    text: `${sh('claude --plugin-dir <clone>/packages/skills')}\nStart without ${inline('--plugin-dir')}.`,
    findings: [],
  },
  {
    name: 'an unattributed flag span that is not shell syntax',
    text: inline('--plugin-dir "directory'),
    findings: [],
  },
  {
    name: 'an explicit invalid inline crust flag in adapter guidance',
    text: `${inline('--plugin-dir')} and ${inline('crust list --bogus')}`,
    findings: [
      'adapters/host/README.md:1: `crust list` is shown with `--bogus`, which `crust help list` does not list',
    ],
  },
  {
    name: 'an explicit invalid shell crust flag in adapter guidance',
    text: sh('claude --plugin-dir <clone>/packages/skills\ncrust list --bogus'),
    findings: [
      'adapters/host/README.md:3: `crust list` is shown with `--bogus`, which `crust help list` does not list',
    ],
  },
]
for (const { name, text, findings } of adapterCases) {
  test(
    [
      `given ${name}`,
      'when checking the CLI contract',
      'it should validate only flags with established crust ownership',
    ].join(', '),
    () => {
      // given
      const documents = [{ path: 'adapters/host/README.md', text }]
      // when
      const report = findDisagreements(COMMANDS)(documents)
      // then
      expect(report.findings.map(describeFinding)).toEqual(findings)
      expect(report.standaloneFlags).toBe(0)
    },
  )
}

test(
  [
    'given a malformed flag span in a crust-routed cookbook',
    'when checking the CLI contract',
    'it should report the unreadable owned span',
  ].join(', '),
  () => {
    // given
    const documents = [
      router(['run']),
      {
        path: 'skills/x/cookbooks/housekeeping.md',
        text: inline('--name "unfinished'),
      },
    ]
    // when
    const report = findDisagreements(COMMANDS)(documents)
    // then
    expect(report.findings.map(describeFinding)).toEqual([
      'skills/x/cookbooks/housekeeping.md:1: cannot read this shell text: unclosed double quote',
    ])
  },
)

test(
  [
    'given multiple routers and normalized fragment links',
    'when judging standalone flags',
    'it should union covered commands and accept their documented flags',
  ].join(', '),
  () => {
    // given
    const documents = [
      router(
        ['update', 'frobnicate'],
        './cookbooks/../cookbooks/housekeeping.md#part',
      ),
      {
        path: 'other/SKILL.md',
        text: '| [book](../skills/x/cookbooks/housekeeping.md) | `crust prune` |',
      },
      {
        path: 'skills/x/cookbooks/housekeeping.md',
        text: '`--tree <working-tree>` and `--yes`',
      },
    ]
    // when
    const report = findDisagreements(COMMANDS)(documents)
    // then
    expect(report.findings.map(describeFinding)).toEqual([
      'skills/x/SKILL.md:1: `crust frobnicate` is not a crust command',
    ])
  },
)

test(
  [
    'given a router span that cannot be read and a non-crust span',
    'when resolving routes',
    'it should report the fault without inventing a route',
  ].join(', '),
  () => {
    // given
    const documents = [
      {
        path: 'SKILL.md',
        text: '| [book](book.md) | `crust ship "unfinished` and `echo crust list` |',
      },
      { path: 'book.md', text: '`--json`' },
    ]
    // when
    const report = findDisagreements(COMMANDS)(documents)
    // then
    expect(report.findings.map(describeFinding)).toEqual([
      'SKILL.md:1: cannot read this shell text: unclosed double quote',
    ])
  },
)

for (const flag of ['--open', '--bogus']) {
  test(
    [
      `given an optional value before ${flag}`,
      'when reading flags',
      'it should not consume the next flag as a value',
    ].join(', '),
    () => {
      // given
      const commands: readonly TCommandSurface[] = [
        {
          name: 'observe',
          args: {
            spec: {
              host: { kind: 'value', flag: '--host', valueOptional: true },
              open: { kind: 'switch', flag: '--open' },
            },
          },
        },
      ]
      // when
      const report = findDisagreements(commands)(
        fixture(sh(`crust observe --host ${flag}`)),
      )
      // then
      expect(report.findings.map(describeFinding)).toEqual(
        flag === '--open' ? [] : [undocumented('observe', '--bogus', 2)],
      )
    },
  )
}

test(
  [
    'given a documented message flag',
    'when the live definition alone is renamed',
    'it should fail the unchanged guidance',
  ].join(', '),
  () => {
    // given
    const documents = fixture(
      sh("crust message <run-id> 'Stop the current work.' --kind abort"),
    )
    const renamed = COMMANDS.map((command) =>
      command.name === 'message'
        ? {
            ...command,
            args: {
              ...command.args,
              spec: Object.fromEntries(
                Object.entries(command.args.spec).map(([key, arg]) => [
                  key,
                  arg.kind !== 'positional' && arg.flag === '--kind'
                    ? { ...arg, flag: '--type' }
                    : arg,
                ]),
              ),
            },
          }
        : command,
    )
    // when
    const before = findDisagreements(COMMANDS)(documents)
    const after = findDisagreements(renamed)(documents)
    // then
    expect(before.findings).toEqual([])
    expect(after.findings.map(describeFinding)).toEqual([
      undocumented('message', '--kind', 2),
    ])
  },
)

test(
  [
    'given a documented tail command',
    'when it is removed from the live registry',
    'it should fail the unchanged guidance',
  ].join(', '),
  () => {
    // given
    const documents = fixture(inline('crust tail <run-id>'))
    const removed = COMMANDS.filter((command) => command.name !== 'tail')
    // when
    const before = findDisagreements(COMMANDS)(documents)
    const after = findDisagreements(removed)(documents)
    // then
    expect(before.findings).toEqual([])
    expect(after.findings.map(describeFinding)).toEqual([unknown('tail', 1)])
  },
)

test(
  [
    'given two documents with crust commands and unattributed flags',
    'when reporting',
    'it should preserve document order and count only established crust guidance',
  ].join(', '),
  () => {
    // given
    const documents = [
      {
        path: 'b.md',
        text: `\`crust list\` and \`--json\`\n${sh('crust config')}`,
      },
      { path: 'a.md', text: '`crust tail` and `--tree`' },
    ]
    // when
    const report = findDisagreements(COMMANDS)(documents)
    // then
    expect(report).toEqual({
      documents: ['b.md', 'a.md'],
      crustCommands: 3,
      standaloneFlags: 0,
      findings: [],
    })
  },
)

test(
  [
    'given a router span with a crust command after another command',
    'when judging a linked standalone flag',
    'it should consult the registered command read from the row',
  ].join(', '),
  () => {
    // given
    const documents = [
      {
        path: 'SKILL.md',
        text: '| [book](book.md) | `echo ready; crust config` |',
      },
      { path: 'book.md', text: '`--import <source>`' },
    ]
    // when
    const report = findDisagreements(COMMANDS)(documents)
    // then
    expect(report.findings.map(describeFinding)).toEqual([
      'book.md:1: `--import` is shown without a command, and `crust help` does not list it for any of: config',
    ])
  },
)

test(
  [
    'given findings in interleaved spans and blocks',
    'when reporting',
    'it should order them by document then line then reading order',
  ].join(', '),
  () => {
    // given
    const documents = [
      {
        path: 'fixture.md',
        text: `\`crust frobnicate\` and \`crust another\`\n${sh('crust third\ncrust list --bogus')}`,
      },
      { path: 'a.md', text: '`crust last`' },
    ]
    // when
    const report = findDisagreements(COMMANDS)(documents)
    // then
    expect(report.findings.map(describeFinding)).toEqual([
      unknown('frobnicate', 1),
      unknown('another', 1),
      unknown('third', 3),
      undocumented('list', '--bogus', 4),
      'a.md:1: `crust last` is not a crust command',
    ])
  },
)
