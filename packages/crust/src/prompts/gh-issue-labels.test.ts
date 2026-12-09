import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { planImport } from '../domains/imports'
import { shippedConfig } from '../testing/shipped-layer'

test(
  [
    'given the shipped issue prompts',
    'when reading label and heading instructions',
    'it should constrain labels to carried work and report only labels read back',
  ].join(', '),
  () => {
    // given
    const user = readFileSync(
      'packages/crust/src/prompts/gh-issue/user.md',
      'utf8',
    )
    const system = readFileSync(
      'packages/crust/src/prompts/gh-issue/system.md',
      'utf8',
    )
    // when
    const variable = user.indexOf(
      '### superseding_handoffs\n\n{{superseding_handoffs}}',
    )
    const labels = user.slice(
      user.indexOf("5. Choose the issue's labels"),
      user.indexOf('\n6. '),
    )
    const filed = user.slice(user.indexOf('\n7. '), user.indexOf('\n8. '))
    const headings = user.slice(
      user.indexOf('When the chain produced handoff documents'),
      user.indexOf('Only when nothing ran before you'),
    )
    // then
    expect(variable).toBeGreaterThan(-1)
    expect(variable).toBeLessThan(user.indexOf('## Intake'))
    expect(labels).toContain('**Activity labels.**')
    expect(labels).toContain('gh label create "<activity>"')
    expect(labels).toContain(
      '`superseding_handoffs` is the only source of Activity labels',
    )
    expect(labels).toContain(
      'Create no label other than those `prompt` names and the Activity labels',
    )
    expect(labels).toContain('is applied once')
    expect(filed).toContain('gh issue view <number> --json labels')
    expect(filed).toContain('Labels applied:')
    expect(filed).toContain('Labels created:')
    expect(filed).toContain('Labels not applied:')
    expect(user.slice(user.indexOf('## Report'))).toContain(
      'Claim only the labels step 7 read back from the issue',
    )
    expect(system).toContain(
      'an Activity label your task takes from `superseding_handoffs`',
    )
    expect(headings).toContain('is the Activity name listed beside it')
    expect(headings).toContain("is the document's file name with its extension")
    expect(headings).toContain("never an Activity's name")
  },
)

test(
  [
    'given file-name and Activity-name handoff headings',
    'when importing the issue',
    'it should import only the Activity section and keep the file-name section unattributed',
  ].join(', '),
  () => {
    // given
    const address = 'https://github.com/owner/repo/issues/1'
    const text =
      '---\n> _Handoff: plan.md_\n---\n\noperator work\n\n---\n> _Handoff: Plan_\n---\n\nactivity work\n\n---\n> _End of handoffs_\n---'
    // when
    const actual = planImport({
      activities: shippedConfig().activities,
      chain: ['build'],
      repoRoot: '/repo',
      handoffDir: '/repo/.handoff',
      comments: [],
      exists: () => false,
      source: {
        kind: 'github-issue',
        written: address,
        address,
        read_at: '',
        updated_at: '',
        number: 1,
        run_id: '',
        sha256: '',
        head: '',
        differs_from_head: false,
        session_id: '',
        forked_session_id: '',
        forked_activity: '',
      },
      body: { address, posted_at: '', text },
    })
    // then
    expect(actual.record?.documents).toEqual([
      {
        source: address,
        activity: 'plan',
        document: '.handoff/plan.md',
        status: 'imported',
        address,
        versions: [{ address, posted_at: '', used: true }],
        appended: [],
      },
    ])
    expect(actual.record?.unattributed).toEqual([
      { source: address, address, label: 'plan.md', reason: 'unknown-label' },
    ])
  },
)
