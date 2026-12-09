import { expect, test } from 'bun:test'
import { openDatabase } from '../../sqlite'
import { MIGRATIONS, SCHEMA } from './trace-schema'

test(
  [
    'given an in-memory trace database',
    'when the schema is applied twice',
    'it should create every table referenced by migrations idempotently',
  ].join(', '),
  () => {
    // given
    const db = openDatabase(':memory:')
    try {
      // when
      db.exec(SCHEMA)
      db.exec(SCHEMA)

      // then
      for (const [table] of MIGRATIONS) {
        expect(
          db.query(`PRAGMA table_info(${table})`).all().length,
        ).toBeGreaterThan(0)
      }
    } finally {
      db.close()
    }
  },
)
