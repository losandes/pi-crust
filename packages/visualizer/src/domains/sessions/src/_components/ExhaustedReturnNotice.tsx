import type { TExhaustedReturn } from '@shared/exhausted-returns'

export const ExhaustedReturnNotice = ({
  entry,
}: Readonly<{ entry: TExhaustedReturn }>) => (
  <div
    data-testid="exhausted-return-notice"
    className="mx-7 mt-5 mb-3 flex min-w-0 gap-2 rounded-xl border-[length:var(--border-width)] border-l-3 border-red bg-panel-2 px-4 py-3.5 wrap-anywhere"
  >
    <span className="flex-none text-red" aria-hidden="true">
      ✗
    </span>
    <div className="min-w-0">
      <p>{entry.block.name} did not run</p>
      <p>
        {entry.block.name} had no attempts left, so nothing ran: no agent was
        started and no attempt was spent, and it has no conversation, tokens or
        cost
      </p>
      <p>
        {entry.from} asked to return to {entry.block.name}
      </p>
      <p className="whitespace-pre-wrap">
        {entry.because.trim() ? entry.because : 'no reason recorded'}
      </p>
      {entry.budget !== undefined && (
        <>
          <p>
            {entry.block.name} had {entry.budget.attempts}{' '}
            {entry.budget.attempts === 1 ? 'attempt' : 'attempts'}
            {entry.budget.spent.length > 0 ? ', spent on:' : ''}
          </p>
          {entry.budget.spent.length > 0 && (
            <ol className="list-decimal pl-5">
              {entry.budget.spent.map((cause, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: recorded causes can repeat and carry no ids or state.
                <li key={`${index}:${cause}`} className="whitespace-pre-wrap">
                  {cause}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  </div>
)
