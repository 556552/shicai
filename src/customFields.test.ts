import { describe, expect, it } from 'vitest'
import {
  compareMaterialCustomFields,
  materialCustomFieldValue,
  matchesCustomFieldFilters,
  normalizeCustomFieldValues,
  normalizeMaterialFieldSchema,
  parseCustomFieldFilterText,
  parseCustomFieldQuotaText,
  normalizeCustomFieldFilters,
  renderMaterialFieldTemplate,
} from './customFields'

const schema = normalizeMaterialFieldSchema({
  fields: [
    { id: 'difficulty', name: '难度', type: 'single_select', options: ['简单', '困难'] },
    { id: 'minutes', name: '耗时', type: 'number' },
    { id: 'ingredients', name: '食材', type: 'multi_select', options: ['米', '蛋'] },
    { id: 'hours', name: '小时', type: 'formula', formula: '{耗时} / 60', precision: 1 },
  ],
})

const easy = { id: 1, value: '蛋炒饭', customFields: { difficulty: '简单', minutes: 15, ingredients: ['米', '蛋'] } }
const hard = { id: 2, value: '宴席', customFields: { difficulty: '困难', minutes: 180 } }

describe('custom field engine', () => {
  it('normalizes configured values and ignores unknown fields', () => {
    expect(normalizeCustomFieldValues(schema, {
      difficulty: '困难',
      minutes: '30',
      ingredients: '米,未知',
      unknown: 'ignored',
    })).toEqual({ difficulty: '困难', minutes: 30, ingredients: ['米'] })
  })

  it('evaluates formulas without executing arbitrary JavaScript', () => {
    expect(materialCustomFieldValue(easy, schema.fields[3], schema)).toBe(0.3)
    const unsafe = normalizeMaterialFieldSchema({ fields: [{ id: 'x', name: 'X', type: 'formula', formula: 'globalThis.alert(1)' }] })
    expect(materialCustomFieldValue(easy, unsafe.fields[0], unsafe)).toBe('globalThis.alert(1)')
  })

  it('parses filters and quotas by stable field definitions', () => {
    expect(parseCustomFieldFilterText('难度=困难, 耗时>=60', schema)).toEqual([
      { fieldId: 'difficulty', operator: 'eq', value: '困难' },
      { fieldId: 'minutes', operator: 'gte', value: 60 },
    ])
    expect(parseCustomFieldQuotaText('难度=困难:2', schema)).toEqual([
      { filter: { fieldId: 'difficulty', operator: 'eq', value: '困难' }, count: 2, label: '难度=困难' },
    ])
  })

  it('filters, sorts, and renders field templates', () => {
    const filters = parseCustomFieldFilterText('食材~蛋, 耗时<30', schema)
    expect(matchesCustomFieldFilters(easy, schema, filters)).toBe(true)
    expect(matchesCustomFieldFilters(hard, schema, filters)).toBe(false)
    expect(compareMaterialCustomFields(easy, hard, schema, { fieldId: 'minutes', direction: 'desc' })).toBeGreaterThan(0)
    expect(renderMaterialFieldTemplate('{序号}. {内容}（{难度}/{小时}h）', easy, schema, 0)).toBe('1. 蛋炒饭（简单/0.3h）')
  })

  it('normalizes custom field filters used by random and automation rules', () => {
    expect(normalizeCustomFieldFilters([{ fieldId: 'minutes', operator: 'gte', value: 60 }, { fieldId: '', operator: 'eq' }]))
      .toEqual([{ fieldId: 'minutes', operator: 'gte', value: 60 }])
  })
})


describe('formula evaluation work', () => {
  it('evaluates a repeated dependency once per item and does not retain stale values', () => {
    const schema = normalizeMaterialFieldSchema({ fields: [
      { id: 'base', name: 'Base', type: 'number' },
      ...Array.from({ length: 12 }, (_, index) => ({
        id: `f${index}`, name: `F${index}`, type: 'formula',
        formula: index ? `{f${index - 1}} + {f${index - 1}}` : '{base} + {base}',
      })),
    ] })
    let reads = 0
    let value = 1
    const item = { customFields: { get base() { reads += 1; return value } } }
    expect(materialCustomFieldValue(item, schema.fields.at(-1)!, schema)).toBe(4096)
    expect(reads).toBe(1)
    value = 3
    expect(materialCustomFieldValue(item, schema.fields.at(-1)!, schema)).toBe(12288)
    expect(reads).toBe(2)
  })

  it('keeps cycle-dependent fallback values separate between roots', () => {
    const schema = normalizeMaterialFieldSchema({ fields: [
      { id: 'a', name: 'A', type: 'formula', formula: 'a({b})' },
      { id: 'b', name: 'B', type: 'formula', formula: 'b({a})' },
      { id: 'root', name: 'Root', type: 'formula', formula: '{a} / {b}' },
    ] })
    expect(materialCustomFieldValue({}, schema.fields[2], schema)).toBe('a(b()) / b(a())')
    expect(renderMaterialFieldTemplate('{a} | {b}', {}, schema)).toBe('a(b()) | b(a())')
  })
})

// 改造前的单次替换语义作为对照：替换值中的花括号不能再被二次展开。
function legacyBuiltinTemplate(template: string, item: { id: number; value: string; title: string | null; itemType: string }, index: number) {
  return (template || '{内容}').replace(/\{([^{}]+)\}/g, (token, rawKey: string) => {
    const key = rawKey.trim().toLocaleLowerCase()
    if (key === '序号' || key === 'index') return String(index + 1)
    if (key === '内容' || key === 'content' || key === 'value' || key === '原文') return item.value
    if (key === '标题' || key === 'title') return item.title ?? ''
    if (key === '类型' || key === 'type') return item.itemType
    if (key === 'id') return String(item.id)
    return token
  })
}

describe('bounded material templates', () => {
  it('keeps default and bounded rendering equivalent to the previous token semantics', () => {
    const templates = ['', '{序号}. {内容}', '{ content }-{ VALUE }-{原文}', '{标题}/{title}/{类型}/{TYPE}/{id}/{index}', '{未知}/{字段}/{内容}', '{{内容}}', '{内容}{内容}{内容}', ' a\n{ title }-{ content }-{序号}  ']
    for (let index = 0; index < 120; index += 1) {
      const item = { id: -index - 1, value: ['普通字', 'abc\nxyz', '{内容}', '🙂文', ''][index % 5], title: index % 3 ? '标题{value}🙂' : null, itemType: ['text', 'image', 'mixed', 'gallery'][index % 4] }
      for (const template of templates) {
        const expected = legacyBuiltinTemplate(template, item, index)
        expect(renderMaterialFieldTemplate(template, item, undefined, index)).toBe(expected)
        expect(renderMaterialFieldTemplate(template, item, undefined, index, expected.length)).toBe(expected)
      }
    }
  })

  it('rejects amplified content before joining an oversized template result', () => {
    const item = { value: '字'.repeat(256 * 1024) }
    expect(() => renderMaterialFieldTemplate('{内容}'.repeat(64), item, undefined, 0, 8 * 1024 * 1024)).toThrow('生成结果过长')
    expect(() => renderMaterialFieldTemplate('12345', item, undefined, 0, 4)).toThrow('生成结果过长')
    expect(() => renderMaterialFieldTemplate('{标题}', { title: '标题过长' }, undefined, 0, 2)).toThrow('生成结果过长')
  })

  it('includes custom field replacements and literal tails in the shared budget', () => {
    expect(renderMaterialFieldTemplate('{难度}/{小时}h', easy, schema, 0, 7)).toBe('简单/0.3h')
    expect(() => renderMaterialFieldTemplate('{难度}/{小时}h', easy, schema, 0, 6)).toThrow('生成结果过长')
    expect(renderMaterialFieldTemplate('{未知}', {}, undefined, 0, 4)).toBe('{未知}')
    expect(renderMaterialFieldTemplate('{标题}', {}, undefined, 0, 0)).toBe('')
  })
})
