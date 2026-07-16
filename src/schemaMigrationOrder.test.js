import { describe, expect, it } from 'vitest'
import { SCHEMA_MIGRATIONS } from '../server/runtime/schema.mjs'

describe('schema migration order', () => {
  it('keeps version order while deferring tag index rebuild until governance', () => {
    const versions = SCHEMA_MIGRATIONS.map((migration) => migration.version)
    expect(versions).toEqual([...versions].sort((left, right) => left - right))
    expect(SCHEMA_MIGRATIONS.find((migration) => migration.name === 'formal_tag_index')?.version).toBe(3)
    expect(SCHEMA_MIGRATIONS.find((migration) => migration.name === 'data_governance')?.version).toBe(10)
    expect(SCHEMA_MIGRATIONS.find((migration) => migration.name === 'background_asset_soft_delete')?.version).toBe(25)
    expect(SCHEMA_MIGRATIONS.find((migration) => migration.name === 'material_library_categories')?.version).toBe(27)
  })

  it('repairs soft-delete columns for existing background asset libraries', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'background_asset_soft_delete')
    const queries = []
    await migration.up({ query: async (sql) => queries.push(sql) })

    expect(queries).toEqual([
      'ALTER TABLE background_assets ADD COLUMN deleted_at TIMESTAMP NULL',
      'ALTER TABLE background_assets ADD COLUMN deleted_by VARCHAR(120) NULL',
      'ALTER TABLE background_assets ADD KEY idx_background_assets_deleted (deleted_at, updated_at)',
    ])
  })

  it('adds material categories without moving existing libraries', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'material_library_categories')
    const queries = []
    await migration.up({ query: async (sql) => queries.push(sql) })

    expect(queries.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS material_categories'))).toBe(true)
    expect(queries).toContain('ALTER TABLE material_groups ADD COLUMN category_id BIGINT UNSIGNED NULL')
    expect(queries).toContain('ALTER TABLE material_groups ADD COLUMN sort_order INT NOT NULL DEFAULT 0')
    expect(queries).toContain('ALTER TABLE material_groups ADD KEY idx_material_groups_category (category_id, sort_order, id)')
  })
})
