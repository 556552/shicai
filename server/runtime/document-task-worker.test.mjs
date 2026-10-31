import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { runDocumentTask } from './document-task-client.mjs'
import { htmlFileOutline, markdownFileOutline } from './library-file-outline.mjs'
import { libraryExternalLinks } from './library-file-preview.mjs'
import { chunkSearchDocument } from '../search/chunking.mjs'

test('background document preparation preserves outlines, links and chunks', async () => {
  for (const source of [`# 标题

**正文** ![图片](b.png) [文件](https://example.org/a.pdf)`, '<script>bad()</script>\n\n$E=mc^2$\n\n```ts\nconst a = 1\n```', '普通文本'.repeat(20_000)]) {
    let yielded = false
    setImmediate(() => { yielded = true })
    const outline = await runDocumentTask({ operation: 'outline', source })
    assert.equal(yielded, true)
    assert.deepEqual(outline, markdownFileOutline(source))
    assert.deepEqual(await runDocumentTask({ operation: 'outline', source, html: true }), htmlFileOutline(source))
    assert.deepEqual(await runDocumentTask({ operation: 'links', source }), libraryExternalLinks(source))
    const document = { body: source, title: '标题', metadataText: '标签' }, config = { targetChunkTokens: 480, maximumChunkTokens: 720, overlapTokens: 80 }
    assert.deepEqual(await runDocumentTask({ operation: 'chunks', document, config }), chunkSearchDocument(document, config))
  }
  await assert.rejects(runDocumentTask({ operation: 'invalid' }), /不支持/)
  assert.deepEqual(await runDocumentTask({ operation: 'chunks', document: { body: 'ok' }, config: {} }), chunkSearchDocument({ body: 'ok' }, {}))
})

test('all runtime workers are included in desktop resource manifests', async () => {
  const [bundle, tauri, apple] = await Promise.all(['../../scripts/bundle-local-service.mjs', '../../src-tauri/tauri.conf.json', '../../apple-client/project.yml'].map((file) => readFile(new URL(file, import.meta.url), 'utf8')))
  for (const name of ['json-parse-worker.mjs', 'document-task-worker.mjs', 'model-worker.mjs', 'random-worker.mjs', 'library-reading-worker.mjs']) {
    assert.ok(bundle.includes(name))
    assert.equal(JSON.parse(tauri).bundle.resources[`resources/${name}`], name)
    assert.ok(apple.includes(name))
  }
})