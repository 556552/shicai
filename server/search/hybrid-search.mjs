import { performance } from 'node:perf_hooks'
import { SEARCH_CONFIG, normalizedSearchMode } from './config.mjs'
import { loadSearchIndexStatus } from './indexer.mjs'
import { createEmbeddingProvider, createRerankProvider } from './model-providers.mjs'
import { hasSearchVectors, searchExactVectors } from './vector-store.mjs'

const SEARCH_KIND_LABELS = new Map([
  ['material', '素材'],
  ['quote', '语录'],
  ['history', '历史'],
  ['import', '导入任务'],
  ['tag', '标签'],
])

function resultKey(item) {
  return `${item.kind}:${item.targetId}`
}

function resultFromVector(row) {
  const metadata = row.metadata ?? {}
  return {
    id: `${row.source_type}:${Number(row.source_id)}`,
    kind: row.source_type,
    title: `${metadata.title ?? ''}`,
    subtitle: `${metadata.subtitle ?? ''}`,
    snippet: `${row.chunk_text ?? metadata.snippet ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 220),
    sourceLabel: `${metadata.sourceLabel ?? ''}`,
    targetId: Number(row.source_id),
    groupId: row.group_id === null || row.group_id === undefined ? null : Number(row.group_id),
    createdAt: metadata.createdAt ?? null,
    updatedAt: metadata.updatedAt ?? null,
    evidence: {
      chunkId: Number(row.chunk_id),
      text: `${row.chunk_text ?? ''}`,
      heading: row.heading ?? null,
      startOffset: Number(row.start_offset ?? 0),
      endOffset: Number(row.end_offset ?? 0),
      vectorScore: Number(row.score ?? 0),
    },
  }
}

export function reciprocalRankFusion(rankings, { constant = 60, weights = [] } = {}) {
  const fused = new Map()
  rankings.forEach((ranking, rankingIndex) => {
    const weight = Number(weights[rankingIndex] ?? 1)
    if (!Number.isFinite(weight) || weight <= 0) return
    // 每个来源按去重后的名次投票，零权重来源不引入候选。
    const seen = new Set()
    ranking.forEach((item) => {
      const key = resultKey(item)
      if (seen.has(key)) return
      seen.add(key)
      const current = fused.get(key) ?? { item, score: 0, ranks: [] }
      current.score += weight / (constant + seen.size)
      current.ranks[rankingIndex] = seen.size
      if (!current.item.evidence && item.evidence) current.item = { ...current.item, evidence: item.evidence }
      fused.set(key, current)
    })
  })
  return [...fused.values()].sort((left, right) => right.score - left.score)
}

function lexicalByKind(response) {
  return new Map((response.groups ?? []).map((group) => [group.kind, group.items ?? []]))
}

function vectorByKind(results) {
  const grouped = new Map()
  for (const row of results) {
    const item = resultFromVector(row)
    const current = grouped.get(item.kind) ?? []
    current.push(item)
    grouped.set(item.kind, current)
  }
  return grouped
}

function boundedBusinessBoost(candidate, query) {
  const title = `${candidate.item.title ?? ''}`.trim().toLowerCase()
  const needle = `${query ?? ''}`.trim().toLowerCase()
  return title && needle && title === needle ? 0.002 : 0
}

function fusedGroups(lexical, vectorRows, parsed, config, modeUsed) {
  const lexicalGroups = lexicalByKind(lexical)
  const vectorGroups = vectorByKind(vectorRows)
  const groups = []
  for (const kind of SEARCH_KIND_LABELS.keys()) {
    const lexicalItems = lexicalGroups.get(kind) ?? []
    const vectorItems = vectorGroups.get(kind) ?? []
    const rankings = modeUsed === 'semantic'
      ? [vectorItems]
      : kind === 'import' || kind === 'tag'
        ? [lexicalItems]
        : [lexicalItems, vectorItems]
    const weights = modeUsed === 'semantic'
      ? [config.vectorWeight]
      : kind === 'import' || kind === 'tag'
        ? [config.lexicalWeight]
        : [config.lexicalWeight, config.vectorWeight]
    const candidates = reciprocalRankFusion(rankings, { constant: config.rrfConstant, weights })
    for (const candidate of candidates) candidate.score += boundedBusinessBoost(candidate, parsed.terms.join(' '))
    candidates.sort((left, right) => right.score - left.score)
    groups.push({ kind, label: SEARCH_KIND_LABELS.get(kind), candidates })
  }
  return groups
}

async function withTimeout(task, timeoutMs, parentSignal) {
  const controller = new AbortController()
  const cancel = () => controller.abort(parentSignal.reason)
  if (parentSignal?.aborted) cancel()
  else parentSignal?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(() => controller.abort(new Error('模型重排超时')), timeoutMs)
  timer.unref?.()
  let abort
  try {
    controller.signal.throwIfAborted()
    return await Promise.race([
      task(controller.signal),
      new Promise((_, reject) => {
        abort = () => reject(controller.signal.reason)
        controller.signal.addEventListener('abort', abort, { once: true })
      }),
    ])
  } finally {
    clearTimeout(timer)
    controller.signal.removeEventListener('abort', abort)
    parentSignal?.removeEventListener('abort', cancel)
  }
}

async function rerankGroups(groups, query, config, provider, signal) {
  if (!provider || config.rerankCandidates <= 0) return false
  const selected = []
  for (const group of groups) {
    if (group.kind === 'import' || group.kind === 'tag') continue
    selected.push(...group.candidates.slice(0, config.rerankCandidates))
  }
  if (!selected.length) return false
  const documents = selected.map(({ item }) => [
    item.title,
    item.evidence?.heading,
    item.evidence?.text || item.snippet,
    item.subtitle,
  ].filter(Boolean).join('\n').slice(0, 4_000))
  const scores = await withTimeout((taskSignal) => provider.rerank(query, documents, { signal: taskSignal }), config.rerankTimeoutMs, signal)
  if (!Array.isArray(scores) || scores.length !== selected.length) throw new Error('模型重排返回数量不匹配')
  if (!scores.every(Number.isFinite)) throw new Error('模型重排返回的分值无效')
  const maximumFused = Math.max(...selected.map((candidate) => candidate.score), 1e-9)
  selected.forEach((candidate, index) => {
    candidate.rerankScore = scores[index]
    candidate.finalScore = candidate.rerankScore + (candidate.score / maximumFused) * 0.05
  })
  for (const group of groups) {
    // 模型分数可为负数，不能与未重排尾部的 RRF 分数直接比较。
    group.candidates.sort((left, right) =>
      Number(right.finalScore !== undefined) - Number(left.finalScore !== undefined)
      || (right.finalScore ?? right.score) - (left.finalScore ?? left.score))
  }
  return true
}

function finalizeResponse(lexical, groups, limit, retrieval) {
  const finalGroups = groups.map((group) => ({
    kind: group.kind,
    label: group.label,
    items: group.candidates.slice(0, limit).map((candidate) => candidate.item),
    count: Math.min(limit, group.candidates.length),
  }))
  return {
    ...lexical,
    total: finalGroups.reduce((sum, group) => sum + group.count, 0),
    groups: finalGroups,
    retrieval,
  }
}

function lexicalOnlyResponse(lexical, limit, retrieval) {
  const groups = (lexical.groups ?? []).map((group) => ({
    ...group,
    items: (group.items ?? []).slice(0, limit),
    count: Math.min(limit, group.items?.length ?? 0),
  }))
  return {
    ...lexical,
    total: groups.reduce((sum, group) => sum + group.count, 0),
    groups,
    retrieval,
  }
}

export async function runHybridGlobalSearch({
  conn,
  withReadConn,
  parsed,
  limit,
  mode,
  loadLexical,
  config = SEARCH_CONFIG,
  providers = {},
  signal,
}) {
  const useReadConn = (handler) => (withReadConn ? withReadConn(handler) : handler(conn))
  signal?.throwIfAborted()
  const startedAt = performance.now()
  const requestedMode = normalizedSearchMode(mode, config)
  const lexicalLimit = requestedMode === 'lexical' ? limit : Math.max(limit, config.lexicalCandidates)
  const lexicalStartedAt = performance.now()
  const lexical = await loadLexical(lexicalLimit)
  signal?.throwIfAborted()
  const lexicalMs = Math.round((performance.now() - lexicalStartedAt) * 10) / 10
  const indexStatus = await useReadConn((readConn) => loadSearchIndexStatus(readConn, config, { countPending: false }))
  const reasons = []
  if (indexStatus.pendingCount > 0) reasons.push(`向量索引仍有 ${indexStatus.pendingCount} 个分块待处理`)
  if (indexStatus.status === 'error' && indexStatus.lastError) reasons.push(indexStatus.lastError)
  const baseRetrieval = {
    requestedMode,
    modeUsed: 'lexical',
    degraded: false,
    reasons,
    reranked: false,
    vectorIndexTruncated: false,
    index: indexStatus,
    timingMs: { lexical: lexicalMs, vector: 0, rerank: 0, total: 0 },
  }
  if (requestedMode === 'lexical' || !parsed.terms.length) {
    baseRetrieval.timingMs.total = Math.round((performance.now() - startedAt) * 10) / 10
    return lexicalOnlyResponse(lexical, limit, baseRetrieval)
  }

  let vectorRows = []
  let vectorTruncated = false
  const vectorStartedAt = performance.now()
  try {
    if (!await useReadConn((readConn) => hasSearchVectors(readConn, config))) {
      reasons.push('向量索引尚未就绪')
    } else {
      const embeddingProvider = providers.embedding ?? createEmbeddingProvider(config)
      if (!embeddingProvider) throw new Error('未配置可用的查询 Embedding 模型')
      const [queryVector] = await embeddingProvider.embed([parsed.terms.join(' ')], { inputType: 'query', signal })
      signal?.throwIfAborted()
      const vectorResult = providers.vectorSearch
        ? await providers.vectorSearch(queryVector, parsed, config)
        : await useReadConn((readConn) => searchExactVectors(readConn, queryVector, parsed, config, signal))
      vectorRows = vectorResult.results ?? []
      vectorTruncated = Boolean(vectorResult.truncated)
      if (vectorTruncated) reasons.push('向量数量超过精确检索上限')
    }
  } catch (error) {
    signal?.throwIfAborted()
    reasons.push(`${error?.message ?? error}`.slice(0, 240))
  }
  baseRetrieval.timingMs.vector = Math.round((performance.now() - vectorStartedAt) * 10) / 10
  if (!vectorRows.length) {
    baseRetrieval.degraded = requestedMode !== 'lexical'
    baseRetrieval.timingMs.total = Math.round((performance.now() - startedAt) * 10) / 10
    return lexicalOnlyResponse(lexical, limit, baseRetrieval)
  }

  const modeUsed = requestedMode === 'semantic' ? 'semantic' : 'hybrid'
  const groups = fusedGroups(lexical, vectorRows, parsed, config, modeUsed)
  const rerankStartedAt = performance.now()
  try {
    baseRetrieval.reranked = await rerankGroups(
      groups,
      parsed.terms.join(' '),
      config,
      providers.rerank === undefined ? createRerankProvider(config) : providers.rerank,
      signal,
    )
  } catch (error) {
    signal?.throwIfAborted()
    reasons.push(`${error?.message ?? error}`.slice(0, 240))
  }
  baseRetrieval.timingMs.rerank = Math.round((performance.now() - rerankStartedAt) * 10) / 10
  baseRetrieval.modeUsed = modeUsed
  baseRetrieval.degraded = reasons.length > 0
  baseRetrieval.vectorIndexTruncated = vectorTruncated
  baseRetrieval.timingMs.total = Math.round((performance.now() - startedAt) * 10) / 10
  return finalizeResponse(lexical, groups, limit, baseRetrieval)
}
