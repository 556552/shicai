import { parentPort } from 'node:worker_threads'

parentPort.on('message', ({ id, payload }) => {
  try {
    const bytes = Buffer.concat(payload.chunks, payload.bytes)
    const text = new TextDecoder('utf-8', { fatal: payload.fatal !== false, ignoreBOM: payload.ignoreBOM === true }).decode(bytes)
    parentPort.postMessage({ id, result: text ? JSON.parse(text) : {} })
  } catch (error) { parentPort.postMessage({ id, error: error.message }) }
})