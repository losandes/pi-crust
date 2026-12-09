import { expect, test } from 'bun:test'
import { MIGRATIONS, SCHEMA } from './index'

test(
  [
    'given the public trace schema entry',
    'when its schema and migrations are read',
    'it should expose session creation and additive migrations',
  ].join(', '),
  () => {
    // given
    const entry = { SCHEMA, MIGRATIONS }

    // when
    const { SCHEMA: schema, MIGRATIONS: migrations } = entry

    // then
    expect(schema).toContain('CREATE TABLE IF NOT EXISTS sessions')
    expect(migrations.length).toBeGreaterThan(0)
  },
)
