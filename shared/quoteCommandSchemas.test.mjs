import assert from 'node:assert/strict'
import test from 'node:test'
import { MAX_ARRAY_LENGTH } from './commandSchemaUtils.mjs'
import { QUOTE_COMMAND_PAYLOAD_SCHEMAS } from './quoteCommandSchemas.mjs'
import { SYSTEM_COMMAND_PAYLOAD_SCHEMAS } from './systemCommandSchemas.mjs'

const validateAddQuotes = QUOTE_COMMAND_PAYLOAD_SCHEMAS.add_quotes
const validateDeleteQuote = QUOTE_COMMAND_PAYLOAD_SCHEMAS.delete_quote
const validateExportQuoteGroup = QUOTE_COMMAND_PAYLOAD_SCHEMAS.export_quote_group
const validateUpdateQuote = QUOTE_COMMAND_PAYLOAD_SCHEMAS.update_quote
const validateAppSettings = SYSTEM_COMMAND_PAYLOAD_SCHEMAS.save_app_settings

test('load_quote_page defaults to recently added while retaining explicit sort choices', () => {
  const validate = QUOTE_COMMAND_PAYLOAD_SCHEMAS.load_quote_page
  assert.equal(validate({ groupId: 3 }).sortMode, 'created_desc')
  for (const sortMode of ['created_desc', 'updated_desc', 'weight_desc', 'weight_asc', 'pinned_first']) {
    assert.equal(validate({ groupId: 3, sortMode }).sortMode, sortMode)
  }
})

test('add_quotes keeps rawText compatibility and validates structured items', () => {
  const raw = validateAddQuotes({ groupId: 3, rawText: '旧调用', autoDeduplicate: true })
  assert.equal(raw.rawText, '旧调用')
  assert.deepEqual(raw.items, [])

  const structured = validateAddQuotes({
    groupId: 3,
    items: [{
      value: '第一行\n第二行',
      tags: ['#标签', 'tag', 'TAG'],
      enabled: false,
      weight: 2.3456,
      pinned: true,
      ignored: '不会透传',
    }],
  })
  assert.equal(structured.rawText, '')
  assert.deepEqual(structured.items, [{
    value: '第一行\n第二行',
    tags: ['标签', 'tag'],
    enabled: false,
    weight: 2.346,
    pinned: true,
  }])
})

test('add_quotes structured items enforce empty, count, tag and field boundaries', () => {
  assert.throws(() => validateAddQuotes({ groupId: 1 }), /语录内容不能为空/)
  assert.throws(() => validateAddQuotes({ groupId: 1, items: [{}] }), /内容\s+不能为空/)
  assert.throws(
    () => validateAddQuotes({ groupId: 1, items: [{ value: 'A', tags: ['含 空格'] }] }),
    /标签格式不正确/,
  )
  assert.throws(
    () => validateAddQuotes({ groupId: 1, items: [{ value: 'A', tags: ['a'.repeat(33)] }] }),
    /标签格式不正确|过长/,
  )
  assert.throws(
    () => validateAddQuotes({
      groupId: 1,
      items: Array.from({ length: MAX_ARRAY_LENGTH + 1 }, () => ({ value: 'A' })),
    }),
    /数量过多/,
  )
  assert.throws(
    () => validateAddQuotes({ groupId: 1, items: [{ value: 'A', enabled: 'yes' }] }),
    /必须是布尔值/,
  )
})

test('export_quote_group defaults to text and only accepts archival JSON as the alternate format', () => {
  assert.deepEqual(validateExportQuoteGroup({ groupId: 9 }), { groupId: 9, format: 'text' })
  assert.deepEqual(validateExportQuoteGroup({ groupId: 9, format: 'json' }), { groupId: 9, format: 'json' })
  assert.throws(() => validateExportQuoteGroup({ groupId: 9, format: 'csv' }), /导出格式.*不支持/)
})

test('update_quote keeps tags optional and validates explicit tags with the structured import rules', () => {
  const omitted = validateUpdateQuote({ id: 4, value: '正文', enabled: true, weight: 1, pinned: false })
  assert.equal(omitted.tags, undefined)
  const explicit = validateUpdateQuote({
    id: 4,
    value: '正文',
    enabled: true,
    weight: 1,
    pinned: false,
    tags: ['#手工', 'TAG', 'tag'],
  })
  assert.deepEqual(explicit.tags, ['手工', 'tag'])
  assert.throws(
    () => validateUpdateQuote({ id: 4, value: '正文', tags: ['含 空格'] }),
    /语录标签格式不正确/,
  )
})

test('delete_quote validates optimistic revision and idempotency metadata', () => {
  assert.deepEqual(validateDeleteQuote({
    id: 4,
    expectedRevision: 7,
    requestId: 'delete-quote-4',
  }), {
    id: 4,
    materialGroupId: null,
    expectedRevision: 7,
    requestId: 'delete-quote-4',
  })
  assert.throws(() => validateDeleteQuote({ id: 4, expectedRevision: 0 }), /数据版本\s+必须大于 0/)
  assert.throws(() => validateDeleteQuote({ id: 4, requestId: 'short' }), /请求编号\s+不正确/)
})

test('save_app_settings accepts an explicit partial mode and defaults to full replacement', () => {
  assert.deepEqual(validateAppSettings({ settings: { theme: 'dark' }, partial: true }), {
    settings: { theme: 'dark' },
    partial: true,
  })
  assert.deepEqual(validateAppSettings({ settings: { theme: 'dark' } }), {
    settings: { theme: 'dark' },
    partial: false,
  })
  assert.throws(
    () => validateAppSettings({ settings: {}, partial: 'sometimes' }),
    /局部设置更新\s+必须是布尔值/,
  )
})