import {
  REGRESSION_GLYPH,
  type TRegression,
} from '@/domains/activity-runs/trace'

type TRegressionNoticeProps = Readonly<{
  name: string
  regression: TRegression
  revisedBy: string | undefined
}>

export const RegressionNotice = ({
  name,
  regression,
  revisedBy,
}: TRegressionNoticeProps) => (
  <div
    data-testid="regression-notice"
    className="mx-7 mt-5 mb-3 flex min-w-0 gap-2 rounded-xl border-[length:var(--border-width)] border-l-3 border-warn bg-panel-2 px-4 py-3.5 wrap-anywhere"
  >
    <span className="flex-none text-warn" aria-hidden="true">
      {REGRESSION_GLYPH}
    </span>
    <div className="min-w-0">
      {regression.rejected && (
        <>
          <p>{name} did not approve</p>
          {regression.blocking.length > 0 ? (
            <ul>
              {regression.blocking.map((finding, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: recorded findings have no ids and may repeat; these list items carry no state.
                <li key={`${index}:${finding}`} className="whitespace-pre-wrap">
                  {finding}
                </li>
              ))}
            </ul>
          ) : (
            <p>no blocking findings recorded</p>
          )}
          <p>
            {revisedBy === undefined
              ? 'no revising run answered this review'
              : `${revisedBy} redid the work`}
          </p>
        </>
      )}
      {regression.to !== '' && (
        <>
          <p>
            {name} asked to return to {regression.to}
          </p>
          <p className="whitespace-pre-wrap">
            {regression.because.trim()
              ? regression.because
              : 'no reason recorded'}
          </p>
        </>
      )}
    </div>
  </div>
)
