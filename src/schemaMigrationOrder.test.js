import { describe, expect, it } from 'vitest'
import { SCHEMA_MIGRATIONS } from '../server/runtime/schema.mjs'

describe('schema migration order', () => {
  it('keeps version order while deferring tag index rebuild until governance', () => {
    const versions = SCHEMA_MIGRATIONS.map((migration) => migration.version)
    expect(versions).toEqual([...versions].sort((left, right) => left - right))
    expect(SCHEMA_MIGRATIONS.find((migration) => migration.name === 'formal_tag_index')?.version).toBe(3)
    expect(SCHEMA_MIGRATIONS.find((migration) => migration.name === 'data_governance')?.version).toBe(10)
  })
})
