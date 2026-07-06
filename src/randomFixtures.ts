import type { RandomCandidate, RandomPreviousState, RandomSelectionRule } from './randomEngine'

export type FixtureRandomItem = {
  id: number
  groupId: number
  value: string
  weight: number
  enabled?: boolean
}

export type RandomEngineFixture = {
  name: string
  rule: RandomSelectionRule
  candidates: Array<RandomCandidate<FixtureRandomItem>>
  previous?: RandomPreviousState
  expectedItemIds?: number[]
  expectedDiagnostics?: Partial<Record<string, number>>
}

export const RANDOM_ENGINE_FIXTURES: RandomEngineFixture[] = [
  {
    name: 'weighted no repeat skips previous item',
    rule: { count: 1, allowRepeat: false, seed: 'fixture-previous', excludePrevious: true },
    previous: { selectedItemIds: [1, 2] },
    candidates: [
      randomFixtureItem(1, 1, 'A', 1),
      randomFixtureItem(2, 1, 'B', 3),
      randomFixtureItem(3, 2, 'C', 2),
    ],
    expectedItemIds: [3],
    expectedDiagnostics: { previousExcludedCount: 2 },
  },
  {
    name: 'tag and type filters leave one candidate',
    rule: {
      count: 1,
      allowRepeat: false,
      seed: 'fixture-filter',
      filters: { tags: ['vip'], itemTypes: ['image'], groupIds: [2] },
    },
    candidates: [
      { ...randomFixtureItem(1, 1, 'A', 1), tags: ['vip'], itemType: 'image' },
      { ...randomFixtureItem(2, 2, 'B', 1), tags: ['vip'], itemType: 'text' },
      { ...randomFixtureItem(3, 2, 'C', 1), tags: ['vip'], itemType: 'image' },
      { ...randomFixtureItem(4, 2, 'D', 1), tags: ['other'], itemType: 'image' },
    ],
    expectedItemIds: [3],
    expectedDiagnostics: { filterExcludedCount: 3 },
  },
  {
    name: 'pity fairness boosts long missed item',
    rule: {
      count: 1,
      allowRepeat: false,
      seed: 'fixture-pity',
      fairness: { enabled: true, mode: 'pity', pityAfterMisses: 3, longMissedBoost: 2 },
    },
    previous: {
      statsByItemId: {
        1: { hitCount: 0, missRounds: 8 },
        2: { hitCount: 8, missRounds: 0 },
      },
    },
    candidates: [
      randomFixtureItem(1, 1, 'A', 1),
      randomFixtureItem(2, 1, 'B', 1),
    ],
    expectedDiagnostics: { fairnessExcludedCount: 0 },
  },
]

export function randomFixtureItem(
  id: number,
  groupId: number,
  value: string,
  weight: number,
): RandomCandidate<FixtureRandomItem> {
  return {
    id,
    groupId,
    value,
    weight,
    enabled: true,
    uniqueKey: value,
    tags: [],
    itemType: 'text',
    item: { id, groupId, value, weight, enabled: true },
  }
}
