import { describe, expect, it, vi } from 'vitest'
import { createReliableRequestStore, parseReliableCandidates, parseReliableCapacities, parseReliableTargetKeys, reliableRequestId, type ReliableInput } from './reliableRandomClient'

const input: ReliableInput = { name: '通用抽奖', candidates: [{ id: '1', value: '甲' }], count: 1,
  allowRepeat: false, keyMode: 'id', maxWinsPerKey: 1, guarantee: { enabled: false, afterMisses: 2, targetKeys: [] } }
const memoryStorage = () => {
  let saved: string | null = null
  return { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value } }
}

describe('reliable session input', () => {
  it('assigns stable nonempty-row identities without merging equal contents', () => {
    expect(parseReliableCandidates(' 甲\r\n\n乙\r甲 ', 'lines')).toEqual([
      { id: '1', uniqueKey: '1', value: '甲', weight: 1 }, { id: '2', uniqueKey: '2', value: '乙', weight: 1 }, { id: '3', uniqueKey: '3', value: '甲', weight: 1 },
    ])
  })
  it('preserves generic weights, shared identities, business data and zero inventory', () => {
    expect(parseReliableCandidates('[{"id":42,"value":"奖项","weight":0,"uniqueKey":"shared","item":{"sku":"a","attributes":[1,true]}}]', 'json')[0])
      .toEqual({ id: '42', value: '奖项', weight: 0, uniqueKey: 'shared', item: { sku: 'a', attributes: [1, true] } })
    expect(parseReliableCapacities('{"shared":0,"other":2}')).toEqual({ shared: 0, other: 2 })
    expect(parseReliableCapacities('')).toBeUndefined()
    expect(parseReliableTargetKeys('1, 3，5')).toEqual(['1', '3', '5'])
    expect(parseReliableTargetKeys('["key with spaces","a,b"]')).toEqual(['key with spaces', 'a,b'])
    expect(() => parseReliableCapacities('{"shared":-1}')).toThrow('非负整数')
    expect(() => parseReliableCandidates('[{"value":"x","weight":"2"}]', 'json')).toThrow('权重')
  })
})

describe('pending reliable requests', () => {
  it('reuses a draw identity through a failed request, remount/reload and session switching', () => {
    const storage = memoryStorage()
    let sequence = 0
    const nextId = () => `request-${++sequence}`
    const first = createReliableRequestStore(storage, nextId)
    const id = first.draw(8)
    expect(first.draw(8)).toBe(id)
    expect(first.draw(9)).not.toBe(id)
    const reloaded = createReliableRequestStore(storage, nextId)
    expect(reloaded.draw(8)).toBe(id)
    reloaded.completeDraw(8, id)
    expect(reloaded.draw(8)).not.toBe(id)
    expect(reloaded.draw(9)).toBe('request-2')
  })
  it('keeps the original create payload until success and then permits a new configuration', () => {
    const storage = memoryStorage()
    const requests = createReliableRequestStore(storage, () => 'request-create')
    const created = requests.create(input)
    expect(createReliableRequestStore(storage).pendingCreate()).toEqual(created)
    expect(requests.create(input)).toBe(created)
    expect(() => requests.create({ ...input, count: 2 })).toThrow('先重试')
    requests.completeCreate(created.requestId)
    expect(requests.create({ ...input, count: 2 }).input.count).toBe(2)
  })
  it('does not let a late response to request A clear a newer pending request B', () => {
    const storage = memoryStorage()
    let sequence = 0
    const requests = createReliableRequestStore(storage, () => `request-${++sequence}`)
    const firstDraw = requests.draw(1)
    requests.completeDraw(1, firstDraw)
    const secondDraw = requests.draw(1)
    requests.completeDraw(1, firstDraw)
    expect(requests.pendingDraw(1)).toBe(secondDraw)
    const firstCreate = requests.create(input)
    requests.completeCreate(firstCreate.requestId)
    const secondCreate = requests.create({ ...input, name: '下一会话' })
    requests.completeCreate(firstCreate.requestId)
    expect(createReliableRequestStore(storage).pendingCreate()).toEqual(secondCreate)
    expect(createReliableRequestStore(storage).pendingDraw(1)).toBe(secondDraw)
  })
  it('fails before returning an identity when persistence is unavailable', () => {
    const requests = createReliableRequestStore({ getItem: () => null, setItem: () => { throw new Error('quota') } }, () => 'unsaved')
    expect(() => requests.draw(1)).toThrow('无法保存')
    expect(requests.pendingDraw(1)).toBeUndefined()
    expect(() => createReliableRequestStore({ getItem: () => '{"draws":[]}', setItem: () => undefined })).toThrow('无法读取')
  })
  it('generates unique request identities on HTTP LAN browsers without randomUUID', () => {
    try {
      vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(171) })
      expect(reliableRequestId()).toBe('ab'.repeat(16))
    } finally { vi.unstubAllGlobals() }
  })
})