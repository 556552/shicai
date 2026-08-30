import assert from 'node:assert/strict'
import test from 'node:test'
import { createImportsRepository } from '../domain/imports.repository.mjs'

test('reading a staged import asset does not hold a database lease during disk I/O', async () => {
  let leaseActive = false
  const repository = createImportsRepository({
    loadImportSession: async () => ({ id: 1 }),
    readFile: async () => {
      assert.equal(leaseActive, false)
      return Buffer.from('asset')
    },
    resolveImportStagingPath: (filePath) => filePath,
    withConfiguredConn: async (handler) => {
      leaseActive = true
      try {
        return await handler({
          execute: async () => [[{
            file_name: 'asset.png',
            mime_type: 'image/png',
            file_size: 5,
            content_hash: 'asset-hash',
            staging_file_path: 'asset.png',
            asset_index: 0,
          }]],
        })
      } finally {
        leaseActive = false
      }
    },
  })
  const result = await repository.get_import_item_asset({ sessionId: 1, clientItemId: 'item-1' })
  assert.equal(result.assets[0].dataUrl, 'data:image/png;base64,YXNzZXQ=')
})
