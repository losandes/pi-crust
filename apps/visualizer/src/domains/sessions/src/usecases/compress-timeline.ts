import { axisTicks } from '@/lib/format'

export type TTimelineInterval = Readonly<{ startMs: number; endMs: number }>

export type TTimelineColumn = Readonly<{
  startMs: number
  endMs: number
  shownBeforeMs: number
}>

export type TTimelineTick = Readonly<{
  offsetMs: number
  pct: number
  label: string
  afterGap: boolean
}>

export type TCompressedTimeline = Readonly<{
  spanMs: number
  shownMs: number
  columns: readonly TTimelineColumn[]
  ticks: readonly TTimelineTick[]
}>

export const compressTimeline = (
  options: Readonly<{
    spanMs: number
    maxTicks: number
    occupied: readonly TTimelineInterval[]
  }>,
): TCompressedTimeline => {
  const spanMs = Math.max(options.spanMs, 1)
  const ticks = axisTicks(options.spanMs, options.maxTicks)
  const occupied = options.occupied.map(({ startMs, endMs }) => ({
    startMs: Math.min(Math.max(startMs, 0), spanMs),
    endMs: Math.min(Math.max(endMs, 0), spanMs),
  }))
  const fullColumns = ticks.map((tick, index) => {
    const startMs = tick.offsetMs
    const endMs = ticks[index + 1]?.offsetMs ?? spanMs
    const final = index === ticks.length - 1
    return {
      startMs,
      endMs,
      label: tick.label,
      displayed: occupied.some(
        (interval) =>
          (interval.startMs < endMs && interval.endMs > startMs) ||
          (startMs <= interval.startMs &&
            (final ? interval.startMs <= endMs : interval.startMs < endMs)),
      ),
    }
  })
  const displayed = fullColumns.flatMap((column, index) =>
    column.displayed
      ? [
          {
            ...column,
            afterGap: index > 0 && !fullColumns[index - 1]?.displayed,
          },
        ]
      : [],
  )
  const columnMs = ticks[1]?.offsetMs ?? spanMs
  const columns = displayed.map((column, index) => ({
    startMs: column.startMs,
    endMs: column.endMs,
    shownBeforeMs: index * columnMs,
  }))
  const shownMs = columns.reduce(
    (sum, column) => sum + column.endMs - column.startMs,
    0,
  )
  return {
    spanMs,
    shownMs,
    columns,
    ticks: displayed.map((column, index) => ({
      offsetMs: column.startMs,
      pct:
        shownMs === 0
          ? 0
          : ((columns[index]?.shownBeforeMs ?? 0) / shownMs) * 100,
      label: column.label,
      afterGap: column.afterGap,
    })),
  }
}

export const projectOffset =
  (timeline: TCompressedTimeline) =>
  (offsetMs: number): number => {
    if (timeline.shownMs === 0) return 0
    if (timeline.shownMs === timeline.spanMs) {
      return Math.max(offsetMs, 0) / timeline.spanMs
    }
    const shown = timeline.columns.reduce(
      (sum, column) =>
        sum +
        Math.min(
          Math.max(offsetMs - column.startMs, 0),
          column.endMs - column.startMs,
        ),
      0,
    )
    return (shown + Math.max(offsetMs - timeline.spanMs, 0)) / timeline.shownMs
  }
