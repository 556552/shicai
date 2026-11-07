import { describe, expect, it } from 'vitest'
import { GENERATION_COMMAND_PAYLOAD_SCHEMAS } from '../shared/generationCommandSchemas.mjs'
import { normalizeRandomRulePayload } from '../server/runtime/random-command-runtime.mjs'
import { generateRandomSelection as client, prepareRandomSampler } from './randomEngine'
import { generateRandomSelection as server } from '../server/random-engine.mjs'

const candidates = [
  { id: 1, value: 'shared', uniqueKey: 'a', weight: 1000, tags: ['x', 'y'], item: {} },
  { id: 2, value: 'only-x', uniqueKey: 'b', weight: 1, tags: ['x'], item: {} },
  { id: 3, value: 'outside', uniqueKey: 'c', weight: 1000, tags: ['z'], item: {} },
]
const quotas = [{ count: 1, filters: { tags: ['x'] } }, { count: 1, filters: { tags: ['y'] } }]

describe.each([['client', client], ['server', server]])('%s quota selection', (_name, generate) => {
  it('reserves the scarce candidate and completes feasible overlapping quotas', () => {
    for (let index = 0; index < 20; index += 1) {
      const result = generate({ count: 2, allowRepeat: false, seed: `overlap:${index}`, quotas }, candidates)
      expect(result.itemIds).toEqual([2, 1])
      expect(result.meta.quotas).toEqual(quotas)
    }
  })

  it('intersects quota filters with the base scope instead of broadening it', () => {
    expect(() => generate({ count: 2, allowRepeat: false, seed: 'scope', filters: { itemIds: [2, 3] }, quotas }, candidates)).toThrow()
  })

  it('rejects excess quota totals without silently truncating them', () => {
    expect(() => generate({ count: 1, allowRepeat: true, quotas }, candidates)).toThrow(/配额/)
  })

  it('allows repetition across quota slots only when requested', () => {
    const repeated = [{ count: 2, filters: { tags: ['y'] } }]
    expect(generate({ count: 2, allowRepeat: true, seed: 'repeat', quotas: repeated }, candidates).itemIds).toEqual([1, 1])
    expect(() => generate({ count: 2, allowRepeat: false, quotas: repeated }, candidates)).toThrow(/配额/)
  })
})

it('uses the same quota selection in both engines and the prepared sampler', () => {
  const rule = { count: 3, allowRepeat: false, seed: 'quota-parity', quotas }
  const expected = client(rule, candidates).itemIds
  expect(server(rule, candidates).itemIds).toEqual(expected)
  expect(prepareRandomSampler(rule, candidates).sample().map((item) => item.id)).toEqual(expected)
})

it('preserves quotas through command validation and backend normalization', () => {
  const payload = GENERATION_COMMAND_PAYLOAD_SCHEMAS.generate_random_selection({
    rule: { count: 2, allowRepeat: false, seed: 'protocol', quotas }, candidates,
  })
  const rule = normalizeRandomRulePayload(payload.rule)
  expect(server(rule, payload.candidates).itemIds).toEqual(['2', '1'])
})