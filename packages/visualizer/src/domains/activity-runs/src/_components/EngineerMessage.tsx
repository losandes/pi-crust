import { fmtClock } from '@/lib/format'
import type { TEngineerMessage } from '../usecases/derive-engineer-actions'

// Panel classes copied from narration/src/_components/NarrationPane.tsx.
const ASKED =
  'relative my-2.5 block rounded-sm bg-blue px-3 py-2.5 font-card text-on-blue'
const ASKED_MARK =
  'mb-1 block font-mono text-xs tracking-wider uppercase opacity-85'
const ASKED_TEXT = 'm-0 leading-normal whitespace-pre-wrap wrap-anywhere'

export const EngineerMessage = ({
  message,
}: Readonly<{ message: TEngineerMessage }>) => (
  <article className={ASKED} data-testid="engineer-message">
    <span className={ASKED_MARK}>
      {message.from} · {message.label}
      {Number.isFinite(message.at) && (
        <>
          {' '}
          <span className="text-faint">
            {fmtClock(new Date(message.at).toISOString())}
          </span>
        </>
      )}
    </span>
    <p className={ASKED_TEXT}>{message.text}</p>
  </article>
)
