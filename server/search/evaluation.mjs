function average(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0
}

function normalizedIds(values) {
  return [...new Set((Array.isArray(values) ? values : []).map((value) => `${value}`.trim()).filter(Boolean))]
}

function discountedGain(binaryRelevance) {
  return binaryRelevance.reduce((score, relevant, index) =>
    score + (relevant ? 1 / Math.log2(index + 2) : 0), 0)
}

// 中文注释：指标函数与具体模型、数据库解耦，可复用于生产查询集和单元测试。
export function evaluateSearchRankings(cases, { k = 10 } = {}) {
  const cutoff = Math.max(1, Math.floor(Number(k) || 10))
  const rows = (Array.isArray(cases) ? cases : []).map((entry, caseIndex) => {
    const relevant = new Set(normalizedIds(entry?.relevant))
    if (!relevant.size) throw new Error(`搜索评测第 ${caseIndex + 1} 项缺少 relevant`)
    const ranked = normalizedIds(entry?.ranked).slice(0, cutoff)
    const relevance = ranked.map((id) => relevant.has(id))
    const hits = relevance.filter(Boolean).length
    const firstRelevant = relevance.findIndex(Boolean)
    const ideal = Array.from({ length: Math.min(cutoff, relevant.size) }, () => true)
    const idealGain = discountedGain(ideal)
    return {
      id: `${entry?.id ?? caseIndex + 1}`,
      recall: hits / relevant.size,
      reciprocalRank: firstRelevant < 0 ? 0 : 1 / (firstRelevant + 1),
      ndcg: idealGain ? discountedGain(relevance) / idealGain : 0,
      hits,
      relevant: relevant.size,
      returned: ranked.length,
    }
  })
  return {
    k: cutoff,
    cases: rows.length,
    recall: average(rows.map((row) => row.recall)),
    mrr: average(rows.map((row) => row.reciprocalRank)),
    ndcg: average(rows.map((row) => row.ndcg)),
    results: rows,
  }
}
