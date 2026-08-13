import { describe, expect, it } from 'vitest'
import {
  BEHAVIOR_ALIGNMENT_CATALOG,
  BEHAVIOR_ALIGNMENT_COVERAGE,
  BEHAVIOR_ALIGNMENT_RECORDS,
  behaviorAlignmentById,
  searchBehaviorAlignmentCatalog,
} from './behaviorMechanismAlignment'

describe('behavior mechanism authoritative alignment catalog', () => {
  it('aligns every one of the 952 versioned HBCP records exactly once', () => {
    expect(BEHAVIOR_ALIGNMENT_COVERAGE).toMatchObject({
      mechanisms: 571,
      techniques: 305,
      theories: 76,
      total: 952,
    })
    expect(BEHAVIOR_ALIGNMENT_RECORDS).toHaveLength(952)
    expect(new Set(BEHAVIOR_ALIGNMENT_RECORDS.map((entry) => entry.id)).size).toBe(952)
    expect(BEHAVIOR_ALIGNMENT_RECORDS.filter((entry) => entry.kind === 'theory')).toHaveLength(76)
    expect(BEHAVIOR_ALIGNMENT_RECORDS.filter((entry) => entry.kind === 'mechanism')).toHaveLength(571)
    expect(BEHAVIOR_ALIGNMENT_RECORDS.filter((entry) => entry.kind === 'technique')).toHaveLength(305)
  })

  it('keeps source identity, provenance, definitions and version metadata auditable', () => {
    expect(BEHAVIOR_ALIGNMENT_CATALOG.sourceCommit).toBe('4b7fec9777e91e5a42ba8068356284006d48e282')
    expect(BEHAVIOR_ALIGNMENT_CATALOG.snapshotDate).toBe('2026-08-06')
    expect(BEHAVIOR_ALIGNMENT_CATALOG.sources).toHaveLength(3)
    expect(BEHAVIOR_ALIGNMENT_RECORDS.every((entry) => entry.sourceId && entry.label && entry.definition && entry.sourceVersion && entry.sourceUrl.startsWith('https://'))).toBe(true)
    expect(BEHAVIOR_ALIGNMENT_RECORDS.filter((entry) => entry.kind !== 'theory').every((entry) => entry.sourceId.includes(':'))).toBe(true)
    expect(BEHAVIOR_ALIGNMENT_RECORDS.filter((entry) => entry.kind === 'theory').every((entry) => entry.triples?.length === entry.tripleCount && Number.isInteger(entry.constructCount))).toBe(true)
  })

  it('searches all source families by labels, definitions, synonyms and source IDs', () => {
    expect(searchBehaviorAlignmentCatalog({ kind: 'theory', query: 'COM-B' }).map((entry) => entry.id)).toContain('theory:8')
    expect(searchBehaviorAlignmentCatalog({ kind: 'mechanism', query: 'positive reinforcement process' }).map((entry) => entry.sourceId)).toContain('BCIO:050738')
    expect(searchBehaviorAlignmentCatalog({ kind: 'technique', query: 'goal setting' }).map((entry) => entry.sourceId)).toEqual(expect.arrayContaining(['BCIO:007002', 'BCIO:007003']))
    expect(searchBehaviorAlignmentCatalog({ query: 'BCIO:050898' })[0]?.label).toBe('self-efficacy belief')
    expect(behaviorAlignmentById('bct:BCIO:007002')?.kind).toBe('technique')
  })
})
