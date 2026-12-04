import { expect, test } from 'bun:test'
import { mount } from '@/lib/testing/component-fixture.test'
import { EMPTY_LEDGER, type TActivityRunLedger } from '../usecases/ledger'
import { DecisionLedger } from './DecisionLedger'

test(
  [
    'given a ledger with questions, decisions and assumptions',
    'when rendered',
    'it should expose outcomes, proposed answers and the evidence needed to review them',
  ].join(', '),
  async () => {
    // given
    const ledger: TActivityRunLedger = {
      total: 7,
      questions: [
        {
          question: 'May I publish?',
          provisional_answer: '',
          consequential: true,
          beyond_this_run: true,
          outcome: 'escalated',
        },
        {
          question: 'Which fixture?',
          provisional_answer: 'Use the small fixture',
          consequential: false,
          beyond_this_run: false,
          outcome: 'decided',
        },
        {
          question: 'Who owns this?',
          provisional_answer: 'Ask the maintainer',
          consequential: false,
          beyond_this_run: false,
          outcome: 'open',
        },
      ],
      decisions: [
        {
          decision: 'Keep the existing API',
          rationale: 'Callers depend on it',
        },
        { decision: 'Use a constant', rationale: '' },
      ],
      assumptions: [
        {
          assumption: 'The queue is ordered',
          invalidated_by: 'Out-of-order delivery',
        },
        { assumption: 'The value is stable', invalidated_by: '' },
      ],
    }
    // when
    await using view = await mount(<DecisionLedger ledger={ledger} />)
    // then
    expect(view.container.querySelectorAll('article')).toHaveLength(7)
    for (const text of [
      'questions',
      'decisions',
      'assumptions',
      'it asked you',
      'it decided',
      'open',
      'beyond this run',
      'consequential',
      'It had no answer it was prepared to defend.',
      'Use the small fixture',
      'Ask the maintainer',
      'Keep the existing API',
      'Callers depend on it',
      'Use a constant',
      'The queue is ordered',
      'wrong if',
      'Out-of-order delivery',
      'The value is stable',
    ])
      expect(view.container.textContent).toContain(text)
  },
)

test(
  [
    'given an empty ledger',
    'when rendered',
    'it should explain that nothing was reported',
  ].join(', '),
  async () => {
    // given
    const ledger = EMPTY_LEDGER
    // when
    await using view = await mount(<DecisionLedger ledger={ledger} />)
    // then
    expect(view.container.textContent).toContain(
      'This activity reported nothing it decided, assumed, or could not answer.',
    )
  },
)
