import { describe, expect, it } from 'vitest'
import { generateRandomSelection as generateClientRandomSelection, prepareRandomSampler } from './randomEngine'
import { generateRandomSelection as generateServerRandomSelection } from '../server/random-engine.mjs'

const candidates = [
  null,
  material(1, 1, 'A', 1),
  material(2, 1, 123, 2, null),
  material(3, 2, 'C', 3, 'dup'),
  material(4, 2, 'C copy', 1, 'dup'),
  material(5, 3, 'zero group', 1),
  { ...material(6, 2, '', 1), value: '   ' },
  { ...material(7, 2, 'disabled', 1), enabled: false },
  material(8, Symbol('runtime-group'), 'symbol group', 1, null),
]

describe('random engine parity', () => {
  it.each([[1, false], [1, true], [4, true]])('keeps cached prepared draws aligned for count %s and repeat %s', (count, allowRepeat) => {
    const sampler = prepareRandomSampler({ count, allowRepeat }, candidates)
    for (const seed of ['first-stream', 'second-stream', 'first-stream']) {
      expect(sampler.sample(seed).map(item => item.id)).toEqual(generateServerRandomSelection({ count, allowRepeat, seed }, candidates).itemIds)
    }
  })

  it('keeps browser and service engines aligned for weighted seeded selection', () => {
    const rule = {
      count: 2,
      allowRepeat: false,
      seed: 'engine-parity',
      weightMode: 'groupRatio',
      groupRatios: { 1: 2, 2: 1, 3: 0 },
      excludePrevious: true,
      excludeScope: 'both',
      fairness: {
        enabled: true,
        mode: 'balanced',
        cooldownRounds: 1,
        recentPenalty: 0.25,
        longMissedBoost: 0.5,
        maxBoost: 3,
        pityAfterMisses: 3,
      },
      engine: 'server',
    }
    const previous = {
      selectedItemIds: ['1'],
      selectedUniqueKeys: ['missing'],
      statsByItemId: {
        2: { missRounds: 4 },
        3: { lastHitRound: 0, missRounds: 1 },
      },
    }

    expect(stableResult(generateServerRandomSelection(rule, candidates, previous))).toEqual(
      stableResult(generateClientRandomSelection(rule, candidates, previous)),
    )
  })

  it('keeps malformed runtime payloads on safe defaults in both engines', () => {
    const previous = { selectedItemIds: 1, selectedUniqueKeys: { broken: true } }
    const serverResult = generateServerRandomSelection(null, candidates, previous)
    const clientResult = generateClientRandomSelection(null, candidates, previous)

    expect(serverResult.selections).toHaveLength(1)
    expect(clientResult.selections).toHaveLength(1)
    expect(stablePool(serverResult)).toEqual(stablePool(clientResult))
  })

  it('keeps seeded malformed runtime rule values aligned in both engines', () => {
    const rule = {
      count: '2',
      allowRepeat: false,
      seed: 123,
      weightMode: 'broken',
      groupRatios: 'broken',
      excludePrevious: true,
      excludeScope: 'broken',
      fairness: 'broken',
      engine: 'broken',
    }
    const previous = { selectedItemIds: 1, selectedUniqueKeys: { broken: true } }

    expect(stableResult(generateServerRandomSelection(rule, candidates, previous))).toEqual(
      stableResult(generateClientRandomSelection(rule, candidates, previous)),
    )
  })

  it('keeps extreme runtime weights finite in both engines', () => {
    const heavyCandidates = [
      material(1, 1, 'heavy', Number.POSITIVE_INFINITY),
      material(2, 1, 'next', 1),
    ]
    const rule = {
      count: 1,
      allowRepeat: false,
      seed: 'extreme-weight',
      fairness: { enabled: true, mode: 'balanced', maxBoost: Number.POSITIVE_INFINITY },
    }

    expect(stablePool(generateServerRandomSelection(rule, heavyCandidates))).toEqual(
      stablePool(generateClientRandomSelection(rule, heavyCandidates)),
    )
  })

  it('keeps unsafe runtime numeric fields aligned in both engines', () => {
    const rule = {
      count: Symbol('count'),
      allowRepeat: true,
      seed: 'unsafe-numeric-fields',
      fairness: {
        enabled: true,
        mode: 'balanced',
        cooldownRounds: Symbol('cooldown'),
        recentPenalty: Symbol('penalty'),
        longMissedBoost: Symbol('missed'),
        maxBoost: Symbol('max'),
        pityAfterMisses: Symbol('pity'),
      },
    }

    expect(stableResult(generateServerRandomSelection(rule, candidates))).toEqual(
      stableResult(generateClientRandomSelection(rule, candidates)),
    )
  })

  it('keeps unsafe fairness stat snapshots from crashing either engine', () => {
    const throwingNumber = {
      valueOf() {
        throw new Error('bad stat')
      },
    }
    const rule = {
      count: 1,
      allowRepeat: false,
      seed: 'unsafe-stats',
      fairness: {
        enabled: true,
        mode: 'balanced',
        cooldownRounds: 1,
        longMissedBoost: 0.5,
        maxBoost: 2,
        pityAfterMisses: 2,
      },
    }
    const previous = {
      statsByItemId: {
        1: { lastHitRound: Symbol('last-hit'), missRounds: throwingNumber },
        2: { lastHitRound: throwingNumber, missRounds: Symbol('miss') },
      },
    }

    expect(stableResult(generateServerRandomSelection(rule, candidates, previous))).toEqual(
      stableResult(generateClientRandomSelection(rule, candidates, previous)),
    )
  })

  it('keeps oversized repeat counts capped in both engines', () => {
    const rule = {
      count: 10001,
      allowRepeat: true,
      seed: 'engine-count-cap',
    }
    const serverResult = generateServerRandomSelection(rule, candidates)
    const clientResult = generateClientRandomSelection(rule, candidates)

    expect(serverResult.selections).toHaveLength(10000)
    expect(clientResult.selections).toHaveLength(10000)
    expect(serverResult.values).toEqual(clientResult.values)
  })
})

function stableResult(result) {
  return {
    algorithm: result.meta.algorithm,
    values: result.values,
    itemIds: result.itemIds,
    diagnostics: result.diagnostics,
    poolHash: result.meta.poolHash,
    poolSnapshot: result.meta.poolSnapshot,
    selectionPoolSnapshot: result.meta.selectionPoolSnapshot,
    weightMode: result.meta.weightMode,
    fairnessMode: result.meta.fairnessMode,
    excludeScope: result.meta.excludeScope,
  }
}

function stablePool(result) {
  return {
    diagnostics: result.diagnostics,
    poolHash: result.meta.poolHash,
    poolSnapshot: result.meta.poolSnapshot,
    selectionPoolSnapshot: result.meta.selectionPoolSnapshot,
    weightMode: result.meta.weightMode,
    fairnessMode: result.meta.fairnessMode,
    excludeScope: result.meta.excludeScope,
  }
}

function material(id, groupId, value, weight, uniqueKey = String(value)) {
  return {
    id,
    groupId,
    value,
    weight,
    enabled: true,
    uniqueKey,
    item: { id, groupId, value, weight, enabled: true },
  }
}
