import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

async function isolatedFunction(file, start, end, context = {}) {
  const source = await readFile(new URL(file, import.meta.url), 'utf8')
  const offset = source.indexOf(start)
  assert.ok(offset >= 0)
  const body = source.slice(offset, source.indexOf(end, offset)).trim()
  return new Function(...Object.keys(context), `return (${body})`)(...Object.values(context))
}

test('model deadline includes a body that stalls after headers', async () => {
  const fetchJson = await isolatedFunction('../search/model-providers.mjs', 'async function fetchJson(', 'function normalizedVectors(', {
    activeHttpModels: 0, SEARCH_CONFIG: { modelMaxResponseBytes: 1024, modelMaxPending: 4 },
    fetch: async (_url, { signal }) => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{'))
        signal.addEventListener('abort', () => controller.error(new Error('body deadline')), { once: true })
      },
    })),
  })
  let deadline
  try {
    await assert.rejects(Promise.race([
      fetchJson('https://audit.invalid', {}, 20),
      new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('application deadline missing')), 250) }),
    ]), /body deadline/)
  } finally {
    clearTimeout(deadline)
  }
})

test('model and release streams stop when their byte budget is crossed', async () => {
  for (const kind of ['model', 'release']) {
    let bytes = 0
    let cancelled = false
    const response = new Response(new ReadableStream({
      pull(controller) {
        if (bytes >= 8192) return controller.close()
        bytes += 512
        controller.enqueue(new Uint8Array(512).fill(32))
      },
      cancel() { cancelled = true },
    }))
    const fetcher = kind === 'model'
      ? await isolatedFunction('../search/model-providers.mjs', 'async function fetchJson(', 'function normalizedVectors(', {
        activeHttpModels: 0, SEARCH_CONFIG: { modelMaxResponseBytes: 1024, modelMaxPending: 4 }, fetch: async () => response,
      })
      : await isolatedFunction('./release-center.mjs', 'async function fetchManifest(', 'function selectedRelease(', {
        APP_UPDATE_MANIFEST_URL: 'https://audit.invalid/manifest.json', APP_UPDATE_REQUEST_TIMEOUT_MS: 100,
        MAX_MANIFEST_BYTES: 1024, fallbackManifest: () => null, normalizeReleaseManifest: (value) => value,
      })
    await assert.rejects(kind === 'model' ? fetcher('https://audit.invalid', {}, 100) : fetcher(async () => response))
    assert.ok(bytes < 8192, `${kind} should not consume the entire oversized response`)
    assert.equal(cancelled, true)
  }
})

test('alert webhook releases its unused response body on both success and error', async () => {
  for (const status of [200, 503]) {
    let cancelled = false
    const notify = await isolatedFunction('./ops.mjs', 'async function notifyOpsAlerts(', 'let cachedPublicHealth', {
      OPS_ALERT_WEBHOOK_URL: 'https://audit.invalid/alerts', OPS_ALERT_MIN_INTERVAL_MS: 1000, OPS_ALERT_TIMEOUT_MS: 10,
      alertStatePath: 'unused', dataDir: 'unused', logsDir: 'unused', path: { join: (...values) => values.join('/') },
      readFile: async () => '{}', mkdir: async () => {}, appendJsonLog: async () => {}, writeFile: async () => {},
      fetch: async () => new Response(new ReadableStream({ cancel() { cancelled = true } }), { status }),
    })
    await notify({ alerts: [{ code: 'test' }] })
    assert.equal(cancelled, true)
  }
})

test('binary uploads close previously acquired handles if a later open fails', async () => {
  let opens = 0
  let closes = 0
  const readParts = await isolatedFunction('./http.mjs', 'async function readRawBodyPartsToFiles(', 'async function compressedFileVariant(', {
    open: async () => { if (++opens === 2) throw new Error('simulated ENOSPC'); return { close: async () => { closes++ } } },
    httpError: (message) => new Error(message),
  })
  await assert.rejects(readParts({ headers: {} }, [{ filePath: 'one', size: 1 }, { filePath: 'two', size: 1 }], 2), /ENOSPC/)
  assert.equal(closes, 1)
})
