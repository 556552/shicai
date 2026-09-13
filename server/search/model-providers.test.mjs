import assert from 'node:assert/strict'
import test from 'node:test'
import { SEARCH_CONFIG } from './config.mjs'
import { createEmbeddingProvider, createRerankProvider } from './model-providers.mjs'

const config = {
  ...SEARCH_CONFIG,
  embeddingProvider: 'openai-compatible',
  embeddingEndpoint: 'https://models.invalid/embeddings',
  embeddingModel: 'test-model',
  embeddingDimensions: 2,
  rerankProvider: 'http-json',
  rerankEndpoint: 'https://models.invalid/rerank',
}

test('embedding responses preserve document order and configured dimensions', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [
    { index: 1, embedding: [0, 1] },
    { index: 0, embedding: [1, 0] },
  ] }))
  const vectors = await createEmbeddingProvider(config).embed(['first', 'second'])
  assert.deepEqual(vectors.map((vector) => [...vector]), [[1, 0], [0, 1]])
})

test('embedding responses reject duplicate, missing and invalid document indices', async (t) => {
  for (const indices of [[0, 0], [1, 2], [0, undefined], [0, 0.5], [0, '1']]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json({
      data: indices.map((index) => ({ index, embedding: [1, 0] })),
    }))
    await assert.rejects(createEmbeddingProvider(config).embed(['first', 'second']), /索引/)
    t.mock.restoreAll()
  }
})

test('embedding responses reject invalid dimensions and non-finite Float32 values', async (t) => {
  for (const embedding of [[], [1], [1, 2, 3], [null, 1], ['1', 0], [1e100, 1], [0, 0]]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [{ index: 0, embedding }] }))
    await assert.rejects(createEmbeddingProvider(config).embed(['first']), /向量/)
    t.mock.restoreAll()
  }
})

test('model responses honor the byte budget of their provider configuration', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    data: [{ index: 0, embedding: [1, 0] }], padding: 'x'.repeat(1_000),
  }))
  await assert.rejects(createEmbeddingProvider({ ...config, modelMaxResponseBytes: 128 }).embed(['first']), /字节预算/)
})

test('rerank responses preserve order including zero scores', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [
    { index: 1, relevance_score: 0.8 }, { index: 0, relevance_score: 0 },
  ] }))
  assert.deepEqual(await createRerankProvider(config).rerank('query', ['first', 'second']), [0, 0.8])
})

test('rerank responses reject incomplete or malformed results instead of fabricating scores', async (t) => {
  for (const results of [undefined, [], [{ index: 0, score: 1 }],
    [{ index: 0, score: 1 }, { index: 0, score: 2 }],
    [{ index: 0, score: 1 }, { index: 2, score: 2 }],
    [{ index: 0, score: 1 }, { index: 1, score: null }],
    [{ index: 0, score: 1 }, { index: 1, score: 'invalid' }],
  ]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ results }))
    await assert.rejects(createRerankProvider(config).rerank('query', ['first', 'second']), /重排/)
    t.mock.restoreAll()
  }
})