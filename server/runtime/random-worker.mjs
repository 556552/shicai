import { parentPort } from 'node:worker_threads'
import { generateRandomSelection } from '../random-engine.mjs'

parentPort?.on('message', ({ id, payload: { rule, candidates, previous } }) => {
  try {
    parentPort.postMessage({ id, result: generateRandomSelection(rule, candidates, previous) })
  } catch (error) {
    parentPort.postMessage({ id, error: error instanceof Error ? error.message : `${error}` })
  }
})
