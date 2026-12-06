import { expect, test } from 'bun:test'
import { buildOutput, reviewOutput } from '../../../../lib/contracts'
import { indexByName, type TPublication } from './publication'

const build: TPublication = {
  contract: 'build',
  envelopes: [buildOutput],
  gates: [{ name: 'build-check', check: () => ({ checks: [] }) }],
}
const review: TPublication = {
  contract: 'review',
  envelopes: [reviewOutput],
  gates: [{ name: 'review-check', check: () => ({ checks: [] }) }],
}

test(
  [
    'given publications with distinct envelopes',
    'when indexing their checks',
    'it should map each envelope name to its owning gates',
  ].join(', '),
  () => {
    // given
    const publications = [build, review]
    // when
    const actual = indexByName(publications)
    // then
    expect(actual).toEqual({
      [buildOutput.name]: build.gates,
      [reviewOutput.name]: review.gates,
    })
  },
)

test(
  [
    'given one publication with two envelopes',
    'when indexing its checks',
    'it should map both names to the same gates',
  ].join(', '),
  () => {
    // given
    const publication = { ...build, envelopes: [buildOutput, reviewOutput] }
    // when
    const actual = indexByName([publication])
    // then
    expect(actual[buildOutput.name]).toBe(build.gates)
    expect(actual[reviewOutput.name]).toBe(build.gates)
  },
)

test(
  [
    'given no publications',
    'when indexing their checks',
    'it should return an empty record',
  ].join(', '),
  () => {
    // given
    // when
    const actual = indexByName([])
    // then
    expect(actual).toEqual({})
  },
)

test(
  [
    'given two publications sharing an envelope name',
    'when indexing their checks',
    'it should refuse the collision and name both publishers in order',
  ].join(', '),
  () => {
    // given
    const second = { ...review, envelopes: [{ ...buildOutput }] }
    // when
    const act = () => indexByName([build, second])
    // then
    expect(act).toThrow(
      new Error(
        "envelope 'BuildOutput' is published by both 'build' and 'review' — one envelope has one owning contract",
      ),
    )
  },
)
