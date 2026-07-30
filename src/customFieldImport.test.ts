import { describe, expect, it } from 'vitest'
import { exportCustomFieldCsv, mapCustomFieldRows, parseDelimitedTable, suggestCustomFieldMappings } from './customFieldImport'
import { normalizeMaterialFieldSchema } from './customFields'

const schema = normalizeMaterialFieldSchema({
  fields: [
    { id: 'difficulty', name: '难度', type: 'single_select', options: ['简单', '困难'], importAliases: ['等级'] },
    { id: 'minutes', name: '耗时', type: 'number' },
  ],
})

describe('custom field import and export', () => {
  it('parses quoted CSV and suggests native/custom mappings', () => {
    const table = parseDelimitedTable('题目,等级,耗时\r\n"甲,乙",困难,30')
    expect(table).toEqual({ headers: ['题目', '等级', '耗时'], rows: [['甲,乙', '困难', '30']] })
    expect(suggestCustomFieldMappings(table.headers, schema)).toEqual({
      题目: 'title',
      等级: 'field:difficulty',
      耗时: 'field:minutes',
    })
  })

  it('maps values and exports configured fields', () => {
    const table = parseDelimitedTable('内容,难度,耗时\n测试,简单,15')
    const entries = mapCustomFieldRows(table, suggestCustomFieldMappings(table.headers, schema), schema)
    expect(entries).toEqual([{ value: '测试', customFields: { difficulty: '简单', minutes: 15 } }])
    expect(exportCustomFieldCsv([{ id: 1, value: '=危险', customFields: entries[0].customFields }], schema))
      .toContain('"\'=危险"')
  })
})
