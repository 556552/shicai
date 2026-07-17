import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveDocumentImportPolicy } from './import-policy.mjs'

test('文档导入策略默认不设容量和数量上限', () => {
  assert.deepEqual(resolveDocumentImportPolicy({}), {
    maxFileBytes: null,
    maxTotalBytes: null,
    maxPreviewItems: null,
    maxPreviewImageBytes: null,
    maxDirectSaveImageBytes: null,
    rangeChunkBytes: 16 * 1024 * 1024,
  })
})

test('只接受服务端运行时的正数上限', () => {
  const policy = resolveDocumentImportPolicy({
    DOCUMENT_IMPORT_MAX_FILE_BYTES: '411041792',
    DOCUMENT_IMPORT_MAX_TOTAL_BYTES: '0',
    DOCUMENT_IMPORT_MAX_PREVIEW_ITEMS: '12000',
    DOCUMENT_IMPORT_MAX_PREVIEW_IMAGE_BYTES: '-1',
    DOCUMENT_IMPORT_MAX_DIRECT_SAVE_IMAGE_BYTES: '900000000',
    DOCUMENT_IMPORT_RANGE_CHUNK_BYTES: '32768',
    VITE_DOCUMENT_IMPORT_MAX_FILE_BYTES: '104857600',
  })
  assert.equal(policy.maxFileBytes, 411041792)
  assert.equal(policy.maxTotalBytes, null)
  assert.equal(policy.maxPreviewItems, 12000)
  assert.equal(policy.maxPreviewImageBytes, null)
  assert.equal(policy.maxDirectSaveImageBytes, 900000000)
  assert.equal(policy.rangeChunkBytes, 64 * 1024)
})
