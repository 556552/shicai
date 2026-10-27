import { parentPort } from 'node:worker_threads'
import { generateCompetition } from '../../shared/competition.mjs'
import { advanceCompetition } from '../../shared/competitionEvolution.mjs'
import { compareCompetitionReport } from '../../shared/competitionComparison.mjs'
import { prepareCompetitionRun } from './competition-storage.mjs'

parentPort?.on('message', ({ id, payload }) => {
  try {
    const { operation, input, previousReportJson, options, previousRequestId } = payload
    let report
    if (operation === 'create') report = generateCompetition(input)
    else {
      const prior = JSON.parse(previousReportJson)
      if (operation === 'advance') report = advanceCompetition(prior, input, options)
      else if (operation === 'compare') report = compareCompetitionReport(prior, input)
      else throw new Error('不支持的模拟计算操作')
      if (operation === 'compare') report.comparison = { sourceRequestId: previousRequestId }
      if (report.evolution) report.evolution = { ...report.evolution, operation, previousRequestId }
    }
    // 排名算法、种子及JSON快照格式保持原样，序列化和容量检查同样在工作线程完成。
    parentPort.postMessage({ id, result: { report, prepared: prepareCompetitionRun(report) } })
  } catch (error) {
    parentPort.postMessage({ id, error: error instanceof Error ? error.message : `${error}` })
  }
})