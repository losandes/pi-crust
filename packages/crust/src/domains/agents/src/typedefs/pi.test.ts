import { expect, test } from 'bun:test'
import { emptyUsage, mergeUsage } from './pi'

test(
  [
    'given two usage breakdowns',
    'when their usage is merged',
    'it should sum every token and cost component',
  ].join(', '),
  () => {
    // given
    const left = {
      input_tokens: 10,
      output_tokens: 5,
      cache_read_tokens: 2,
      cache_write_tokens: 1,
      reasoning_tokens: 3,
      total_tokens: 18,
      input_cost: 0.25,
      output_cost: 0.5,
      cache_read_cost: 0.75,
      cache_write_cost: 1,
      total_cost: 2.5,
    }
    const right = {
      input_tokens: 20,
      output_tokens: 6,
      cache_read_tokens: 4,
      cache_write_tokens: 2,
      reasoning_tokens: 4,
      total_tokens: 32,
      input_cost: 1.25,
      output_cost: 1.5,
      cache_read_cost: 1.75,
      cache_write_cost: 2,
      total_cost: 6.5,
    }

    // when
    const actual = mergeUsage(left, right)

    // then
    expect(actual).toEqual({
      input_tokens: 30,
      output_tokens: 11,
      cache_read_tokens: 6,
      cache_write_tokens: 3,
      reasoning_tokens: 7,
      total_tokens: 50,
      input_cost: 1.5,
      output_cost: 2,
      cache_read_cost: 2.5,
      cache_write_cost: 3,
      total_cost: 9,
    })
  },
)

test(
  [
    'given a usage breakdown and empty usage',
    'when they are merged in either order',
    'it should preserve the usage breakdown',
  ].join(', '),
  () => {
    // given
    const usage = {
      input_tokens: 10,
      output_tokens: 5,
      cache_read_tokens: 2,
      cache_write_tokens: 1,
      reasoning_tokens: 3,
      total_tokens: 18,
      input_cost: 0.25,
      output_cost: 0.5,
      cache_read_cost: 0.75,
      cache_write_cost: 1,
      total_cost: 2.5,
    }

    // when
    const emptyRight = mergeUsage(usage, emptyUsage)
    const emptyLeft = mergeUsage(emptyUsage, usage)

    // then
    expect(emptyRight).toEqual(usage)
    expect(emptyLeft).toEqual(usage)
  },
)
