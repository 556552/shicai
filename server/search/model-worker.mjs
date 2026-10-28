import { parentPort } from 'node:worker_threads'
import { runLocalModel } from './local-models.mjs'

parentPort.on('message', async ({ id, payload }) => {
  try { parentPort.postMessage({ id, result: await runLocalModel(payload) }) }
  catch (error) { parentPort.postMessage({ id, error: error.message }) }
})