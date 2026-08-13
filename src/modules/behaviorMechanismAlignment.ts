import { gunzipSync, strFromU8 } from 'fflate'
import compressedCatalog from '../data/behavior-mechanism-alignment-v2026-08-06'
import { BEHAVIOR_ALIGNMENT_MANIFEST } from './behaviorMechanismAlignmentMeta'

export { BEHAVIOR_ALIGNMENT_COVERAGE, BEHAVIOR_ALIGNMENT_MANIFEST } from './behaviorMechanismAlignmentMeta'

export type BehaviorAlignmentKind = 'mechanism' | 'technique' | 'theory'

export type BehaviorAlignmentRecord = {
  constructCount?: number
  definition: string
  hierarchyDepth?: number
  id: string
  kind: BehaviorAlignmentKind
  label: string
  parentSourceId?: string
  source: string
  sourceId: string
  sourceUrl: string
  sourceVersion: string
  synonyms: readonly string[]
  tripleCount?: number
  triples?: readonly string[]
}

export type BehaviorAlignmentCatalog = {
  catalogVersion: string
  counts: {
    mechanisms: number
    techniques: number
    theories: number
    total: number
  }
  entries: readonly BehaviorAlignmentRecord[]
  retrievedAt: string
  schemaVersion: number
  snapshotDate: string
  sourceCommit: string
  sources: readonly {
    name: string
    url: string
    version: string
  }[]
}

export const BEHAVIOR_ALIGNMENT_KIND_LABELS: Readonly<Record<BehaviorAlignmentKind, string>> = Object.freeze({
  mechanism: '作用机制',
  technique: '行为改变技术',
  theory: '行为改变理论',
})

const EXPECTED_COUNTS = BEHAVIOR_ALIGNMENT_MANIFEST.counts

function decodeCatalog(value: string): unknown {
  const binary = atob(value)
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  return JSON.parse(strFromU8(gunzipSync(bytes))) as unknown
}

/** 中文注释：启动时校验权威快照，避免源文件更新或生成错误让“952 条”静默失真。 */
function validateCatalog(value: unknown): asserts value is BehaviorAlignmentCatalog {
  const catalog = value as { counts?: unknown; entries?: unknown }
  if (!Array.isArray(catalog.entries) || !catalog.counts || typeof catalog.counts !== 'object') throw new Error('行为机制权威对齐目录缺少条目或计数')
  const declaredCounts = catalog.counts as Partial<BehaviorAlignmentCatalog['counts']>
  const entries = catalog.entries as unknown[]
  const ids = new Set<string>()
  const actual = { mechanisms: 0, techniques: 0, theories: 0, total: entries.length }
  entries.forEach((value) => {
    const entry = value as Partial<BehaviorAlignmentRecord>
    if (!entry.id || !entry.label || !entry.definition || !entry.sourceId || !entry.sourceUrl || !entry.sourceVersion || !Array.isArray(entry.synonyms)) {
      throw new Error(`行为机制权威对齐条目字段不完整：${entry.id || 'unknown'}`)
    }
    if (ids.has(entry.id)) throw new Error(`行为机制权威对齐条目 ID 重复：${entry.id}`)
    ids.add(entry.id)
    if (entry.kind === 'theory') actual.theories += 1
    else if (entry.kind === 'mechanism') actual.mechanisms += 1
    else if (entry.kind === 'technique') actual.techniques += 1
    else throw new Error(`行为机制权威对齐条目类型未知：${entry.id}`)
    if (entry.kind === 'theory' && (!Number.isInteger(entry.constructCount) || !Number.isInteger(entry.tripleCount) || entry.triples?.length !== entry.tripleCount)) {
      throw new Error(`行为改变理论结构不完整：${entry.id}`)
    }
    if (entry.kind !== 'theory' && !Number.isInteger(entry.hierarchyDepth)) throw new Error(`行为本体层级不完整：${entry.id}`)
  })
  for (const key of Object.keys(EXPECTED_COUNTS) as Array<keyof typeof EXPECTED_COUNTS>) {
    if (actual[key] !== EXPECTED_COUNTS[key] || declaredCounts[key] !== EXPECTED_COUNTS[key]) {
      throw new Error(`行为机制权威对齐数量错误：${key} 应为 ${EXPECTED_COUNTS[key]}，实际为 ${actual[key]}`)
    }
  }
  const metadata = value as Partial<BehaviorAlignmentCatalog>
  if (metadata.catalogVersion !== BEHAVIOR_ALIGNMENT_MANIFEST.catalogVersion || metadata.snapshotDate !== BEHAVIOR_ALIGNMENT_MANIFEST.snapshotDate || metadata.sourceCommit !== BEHAVIOR_ALIGNMENT_MANIFEST.sourceCommit) {
    throw new Error('行为机制权威对齐目录与轻量清单版本不一致')
  }
}

const catalogCandidate = decodeCatalog(compressedCatalog)
validateCatalog(catalogCandidate)

export const BEHAVIOR_ALIGNMENT_CATALOG = Object.freeze(catalogCandidate)
export const BEHAVIOR_ALIGNMENT_RECORDS = BEHAVIOR_ALIGNMENT_CATALOG.entries
const alignmentById = new Map(BEHAVIOR_ALIGNMENT_RECORDS.map((entry) => [entry.id, entry]))

export function behaviorAlignmentById(id: string) {
  return alignmentById.get(id)
}

function normalizeSearch(value: string) {
  return value.trim().toLocaleLowerCase('zh-CN')
}

export function searchBehaviorAlignmentCatalog(input: {
  kind?: BehaviorAlignmentKind | 'all'
  query?: string
} = {}) {
  const terms = normalizeSearch(input.query ?? '').split(/\s+/).filter(Boolean)
  return BEHAVIOR_ALIGNMENT_RECORDS.filter((entry) => {
    if (input.kind && input.kind !== 'all' && entry.kind !== input.kind) return false
    if (!terms.length) return true
    const searchable = normalizeSearch([
      entry.label,
      entry.definition,
      entry.sourceId,
      entry.parentSourceId ?? '',
      ...entry.synonyms,
      ...(entry.triples ?? []),
    ].join(' '))
    return terms.every((term) => searchable.includes(term))
  })
}
