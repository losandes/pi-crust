import { expect, test } from 'bun:test'
import { axisTicks } from '@/lib/format'
import { compressTimeline, projectOffset } from './compress-timeline'

const h = 3_600_000
const interval = (start: number, end = start) => ({
  startMs: start * h,
  endMs: end * h,
})
const canonical = [interval(0, 5), interval(8, 9.5)]

const cases = [
  {
    name: 'the canonical gap @SC1 @SC2 @SC3 @SC4',
    span: 9.5,
    occupied: canonical,
    labels: ['0s', '1h', '2h', '3h', '4h', '8h', '9h'],
    gaps: ['8h'],
  },
  {
    name: 'continuous work @SC1 @SC2',
    span: 4.5,
    occupied: [interval(0, 4.5)],
    labels: ['0s', '1h', '2h', '3h', '4h'],
    gaps: [],
  },
  {
    name: 'multiple gaps @SC2',
    span: 9.5,
    occupied: [interval(0, 2), interval(4, 6), interval(8, 9.5)],
    labels: ['0s', '1h', '4h', '5h', '8h', '9h'],
    gaps: ['4h', '8h'],
  },
  {
    name: 'an instant during the wait @SC1',
    span: 9.5,
    occupied: [...canonical, interval(6 + 1 / 3)],
    labels: ['0s', '1h', '2h', '3h', '4h', '6h', '8h', '9h'],
    gaps: ['6h', '8h'],
  },
  {
    name: 'trailing idle hours @SC1',
    span: 5,
    occupied: [interval(0, 2 / 3)],
    labels: ['0s'],
    gaps: [],
  },
  {
    name: 'ten minute columns @SC1',
    span: 55 / 60,
    occupied: [interval(0, 1 / 3), interval(2 / 3, 55 / 60)],
    labels: ['0s', '10m', '40m', '50m'],
    gaps: ['40m'],
  },
  {
    name: 'leading idle hours @SC1 @SC2',
    span: 4.5,
    occupied: [interval(2 + 1 / 6, 4.5)],
    labels: ['2h', '3h', '4h'],
    gaps: ['2h'],
  },
  {
    name: 'an end exactly at five hours @SC1',
    span: 9.5,
    occupied: canonical,
    labels: ['0s', '1h', '2h', '3h', '4h', '8h', '9h'],
    gaps: ['8h'],
  },
  {
    name: 'one long activity @SC5',
    span: 5,
    occupied: [interval(1.5, 4.5)],
    labels: ['1h', '2h', '3h', '4h'],
    gaps: ['1h'],
  },
  {
    name: 'out of range intervals @SC1',
    span: 9.5,
    occupied: [interval(-2, 5), interval(8, 12)],
    labels: ['0s', '1h', '2h', '3h', '4h', '8h', '9h'],
    gaps: ['8h'],
  },
  {
    name: 'an instant at the final boundary @SC1',
    span: 4,
    occupied: [interval(4)],
    labels: ['4h'],
    gaps: ['4h'],
  },
  {
    name: 'instants beyond both ends @SC1',
    span: 9.5,
    occupied: [interval(-2), interval(12)],
    labels: ['0s', '9h'],
    gaps: ['9h'],
  },
  {
    name: 'no timed items @SC1',
    span: 9.5,
    occupied: [],
    labels: [],
    gaps: [],
  },
]

for (const { name, span, occupied, labels, gaps } of cases) {
  test(
    [
      `given ${name}`,
      'when compressing the timeline',
      'it should retain exactly the occupied real-time columns',
    ].join(', '),
    () => {
      // given
      const spanMs = span * h

      // when
      const timeline = compressTimeline({ spanMs, maxTicks: 7, occupied })

      // then
      expect(timeline.ticks.map((tick) => tick.label)).toEqual(labels)
      expect(
        timeline.ticks
          .filter((tick) => tick.afterGap)
          .map((tick) => tick.label),
      ).toEqual(gaps)
      expect(timeline.ticks.map((tick) => tick.offsetMs)).toEqual(
        timeline.columns.map((column) => column.startMs),
      )
      for (const [index, tick] of timeline.ticks.entries()) {
        expect(tick.pct).toBe(
          timeline.shownMs
            ? (timeline.columns[index].shownBeforeMs / timeline.shownMs) * 100
            : 0,
        )
      }
    },
  )
}

test(
  [
    'given the canonical gap @SC3 @SC4 @SC5 @SC8',
    'when projecting real elapsed times',
    'it should remove only the hidden duration and preserve column distances',
  ].join(', '),
  () => {
    // given
    const timeline = compressTimeline({
      spanMs: 9.5 * h,
      maxTicks: 7,
      occupied: canonical,
    })

    // when
    const project = projectOffset(timeline)
    const positions = timeline.ticks.map((tick) => tick.pct)

    // then
    expect(timeline.shownMs).toBe(6.5 * h)
    expect(positions).toEqual(
      [0, 1, 2, 3, 4, 5, 6].map((offset) => (offset / 6.5) * 100),
    )
    expect(project((8 + 1 / 6) * h)).toBeCloseTo((5 + 1 / 6) / 6.5, 12)
    expect(project(6 * h)).toBe(5 / 6.5)
    expect(project(9.5 * h)).toBe(1)
    expect(positions[5] - positions[4]).toBeCloseTo(
      positions[4] - positions[3],
      12,
    )
    expect(project(10 * h)).toBe(7 / 6.5)
  },
)

test(
  [
    'given a timeline with no idle columns @SC1 @SC2',
    'when projecting offsets and reading ticks',
    'it should retain the original linear scale exactly',
  ].join(', '),
  () => {
    // given
    const timeline = compressTimeline({
      spanMs: 4.5 * h,
      maxTicks: 7,
      occupied: [interval(0, 4.5)],
    })

    // when
    const project = projectOffset(timeline)

    // then
    expect(timeline.ticks).toEqual(
      axisTicks(4.5 * h, 7).map((tick) => ({ ...tick, afterGap: false })),
    )
    for (const offset of [0, 0.123, h, 4.5 * h, 6 * h])
      expect(project(offset)).toBe(offset / (4.5 * h))
    expect(project(-h)).toBe(0)
  },
)

test(
  [
    'given partial occupied columns @SC1 @SC5',
    'when projecting an item within a retained column',
    'it should keep its fractional position',
  ].join(', '),
  () => {
    // given
    const trailing = compressTimeline({
      spanMs: 5 * h,
      maxTicks: 7,
      occupied: [interval(0, 2 / 3)],
    })
    const long = compressTimeline({
      spanMs: 5 * h,
      maxTicks: 7,
      occupied: [interval(1.5, 4.5)],
    })

    // when
    const end = projectOffset(trailing)((2 / 3) * h)
    const longProject = projectOffset(long)

    // then
    expect(end).toBe(2 / 3)
    expect(longProject(1.5 * h)).toBe(0.5 / 4)
    expect(longProject(4.5 * h)).toBe(3.5 / 4)
  },
)

for (const occupied of [[], [interval(4)]]) {
  test(
    [
      'given no occupied duration @SC1',
      `when projecting ${occupied.length ? 'a final instant' : 'an empty run'}`,
      'it should return zero without dividing by zero',
    ].join(', '),
    () => {
      // given
      const timeline = compressTimeline({
        spanMs: 4 * h,
        maxTicks: 7,
        occupied,
      })

      // when
      const projected = projectOffset(timeline)(5 * h)

      // then
      expect(timeline.shownMs).toBe(0)
      expect(projected).toBe(0)
      expect(timeline.columns).toHaveLength(occupied.length)
    },
  )
}

test(
  [
    'given a zero span @SC1',
    'when an instant occupies its origin',
    'it should use a one millisecond span',
  ].join(', '),
  () => {
    // given
    const occupied = [interval(0)]

    // when
    const timeline = compressTimeline({ spanMs: 0, maxTicks: 7, occupied })

    // then
    expect(timeline.spanMs).toBe(1)
    expect(projectOffset(timeline)(0.5)).toBe(0.5)
  },
)
