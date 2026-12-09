import { expect, test } from 'bun:test'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { observeDeps } from './index'

test(
  [
    'given the public observation domain in a clone',
    'when resolving its visualizer application',
    'it should provide the source API entry point',
  ].join(', '),
  () => {
    // given
    const app = observeDeps.app
    // when
    const server = statSync(join(app, 'server/index.ts'))
    // then
    expect(server.isFile()).toBe(true)
  },
)
