import type { TFailedAttempt } from '@/domains/activity-runs/trace'

export const FailedAttemptNotice = ({
  name,
  attempt,
}: Readonly<{ name: string; attempt: TFailedAttempt }>) => (
  <div
    data-testid="failed-attempt-notice"
    className="mx-7 mt-5 mb-3 flex min-w-0 gap-2 rounded-xl border-[length:var(--border-width)] border-l-3 border-red bg-panel-2 px-4 py-3.5 wrap-anywhere"
  >
    <span className="flex-none text-red" aria-hidden="true">
      ✗
    </span>
    <div className="min-w-0">
      <p>{name} failed, and a later attempt replaced it</p>
      {attempt.checks.length > 0 && (
        <ul>
          {attempt.checks.map((check, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: recorded gate verdicts can repeat and carry no ids or state.
            <li key={`${index}:${check.gate}`}>
              {check.gate}
              {check.items.length > 0 ? `: ${check.items.join(', ')}` : ''}
            </li>
          ))}
        </ul>
      )}
    </div>
  </div>
)
