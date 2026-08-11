import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { evaluateSearchRankings } from '../server/search/evaluation.mjs'

const datasetPath = process.argv[2] ? path.resolve(process.argv[2]) : ''
if (!datasetPath) throw new Error('用法：npm run evaluate:search -- <查询集.json>')
const source = JSON.parse(await readFile(datasetPath, 'utf8'))
const cases = Array.isArray(source) ? source : source.cases
if (!Array.isArray(cases) || !cases.length) throw new Error('搜索评测集必须包含非空 cases 数组')

const endpoint = `${process.env.SEARCH_EVAL_ENDPOINT ?? 'http://127.0.0.1:4174/api/global_search'}`.trim()
const accessToken = `${process.env.SEARCH_EVAL_ACCESS_TOKEN ?? ''}`.trim()
const defaultMode = `${source.mode ?? process.env.SEARCH_EVAL_MODE ?? 'hybrid'}`.trim()
const limit = Math.max(1, Math.min(50, Math.floor(Number(source.k ?? process.env.SEARCH_EVAL_K) || 10)))
const timeoutMs = Math.max(1_000, Math.min(180_000, Math.floor(Number(process.env.SEARCH_EVAL_TIMEOUT_MS) || 30_000)))
const rankings = []

for (const [index, entry] of cases.entries()) {
  const query = `${entry?.query ?? ''}`.trim()
  const kind = `${entry?.kind ?? 'material'}`.trim()
  const relevant = Array.isArray(entry?.relevantTargetIds) ? entry.relevantTargetIds : []
  if (!query || !relevant.length) throw new Error(`搜索评测第 ${index + 1} 项缺少 query 或 relevantTargetIds`)
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(accessToken ? { 'x-access-token': accessToken } : {}),
    },
    body: JSON.stringify({ query, limit, mode: entry.mode ?? defaultMode }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new Error(`搜索评测请求失败：HTTP ${response.status} ${body?.error ?? ''}`.trim())
  const group = body?.groups?.find((candidate) => candidate.kind === kind)
  rankings.push({
    id: entry.id ?? `${kind}:${index + 1}`,
    relevant,
    ranked: (group?.items ?? []).map((item) => item.targetId),
  })
}

const report = evaluateSearchRankings(rankings, { k: limit })
console.log(JSON.stringify({ endpoint, mode: defaultMode, ...report }, null, 2))

const thresholds = [
  ['recall', Number(process.env.SEARCH_EVAL_MIN_RECALL)],
  ['mrr', Number(process.env.SEARCH_EVAL_MIN_MRR)],
  ['ndcg', Number(process.env.SEARCH_EVAL_MIN_NDCG)],
]
for (const [metric, minimum] of thresholds) {
  if (Number.isFinite(minimum) && report[metric] < minimum) {
    throw new Error(`${metric.toUpperCase()}@${limit} ${report[metric].toFixed(4)} 低于门禁 ${minimum}`)
  }
}
