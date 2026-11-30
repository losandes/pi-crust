import {
  REGRESSION_GLYPH,
  type TRegression,
} from '@/domains/activity-runs/trace'

type TRegressionNoticeProps = Readonly<{
  name: string
  regression: TRegression
}>

export const RegressionNotice = ({
  name,
  regression,
}: TRegressionNoticeProps) => (
  <div
    data-testid="regression-notice"
    className="mx-7 mt-5 mb-3 flex min-w-0 gap-2 rounded-xl border-[length:var(--border-width)] border-l-3 border-warn bg-panel-2 px-4 py-3.5 wrap-anywhere"
  >
    <span className="flex-none text-warn" aria-hidden="true">
      {REGRESSION_GLYPH}
    </span>
    <div className="min-w-0">
      <p>
        {name} sent the run back to {regression.to}
      </p>
      <p className="whitespace-pre-wrap">
        {regression.because || 'no reason recorded'}
      </p>
    </div>
  </div>
)
