import { parentPort } from 'node:worker_threads'
import { generateRandomSelection } from '../random-engine.mjs'

// 每线程只保留最近一个数据库候选包及一个固定抽样池，换包时一起淘汰。
let bundle, poolCache
parentPort?.on('message', ({ id, sharedInput, payload: { rule, candidates, previous, useBundle } }) => {
  try {
    if (sharedInput) { bundle = sharedInput; poolCache = {} }
    const result = useBundle
      ? generateRandomSelection(rule, bundle.candidates, previous, bundle, poolCache)
      : generateRandomSelection(rule, candidates, previous)
    parentPort.postMessage({ id, result })
  } catch (error) {
    parentPort.postMessage({ id, error: error instanceof Error ? error.message : `${error}` })
  }
})
