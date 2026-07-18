import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

test('media storage follows the configured application data directory', async () => {
  const previous = process.env.APP_DATA_DIR
  const dataDir = path.join(os.tmpdir(), `random-token-media-${process.pid}`)
  process.env.APP_DATA_DIR = dataDir
  try {
    const module = await import(`../media/assets.mjs?data-dir-test=${Date.now()}`)
    assert.equal(module.MEDIA_DATA_DIR, dataDir)
    assert.equal(module.materialUploadDir, path.join(dataDir, 'uploads', 'materials'))
    assert.equal(module.backgroundUploadDir, path.join(dataDir, 'uploads', 'backgrounds'))
  } finally {
    if (previous === undefined) delete process.env.APP_DATA_DIR
    else process.env.APP_DATA_DIR = previous
  }
})
