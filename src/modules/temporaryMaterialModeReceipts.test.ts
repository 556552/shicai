import { expect, it } from 'vitest'
import { canContainMaterialGroups } from '../../shared/materialHierarchy.mjs'
import type { MaterialGroup } from './appSupport'
import { reconcileTemporaryMaterialModeReceipts } from './temporaryMaterialModeReceipts'

const direct: MaterialGroup = { id: 1, name: '共享素材库', parentGroupId: null, contentMode: 'direct', itemCount: 0, displayConfig: {}, createdAt: '', updatedAt: '' }

it('keeps the mode receipt after a failed refresh but yields to the next authoritative snapshot even if another client changed it back', () => {
  const before = [direct]
  const receipts = new Map([[1, { sourceGroups: before, group: { ...direct, contentMode: 'mixed' as const } }]])
  const waiting = reconcileTemporaryMaterialModeReceipts(before, receipts)
  expect(canContainMaterialGroups(waiting.groups[0])).toBe(true)
  expect(waiting.receipts).toBe(receipts)
  const reordered = reconcileTemporaryMaterialModeReceipts([...before], receipts, before)
  expect(reordered.receipts).toBe(receipts)
  expect(canContainMaterialGroups(reordered.groups[0])).toBe(true)
  // 收到 mixed 回执后，另一客户端改回 direct；刷新从未经过 mixed，也必须接管能力。
  const refreshed = [{ ...direct, updatedAt: '2026-11-15 16:30:00' }]
  const authoritative = reconcileTemporaryMaterialModeReceipts(refreshed, waiting.receipts)
  expect(authoritative.groups[0]).toBe(refreshed[0])
  expect(canContainMaterialGroups(authoritative.groups[0])).toBe(false)
  expect(authoritative.receipts.size).toBe(0)
  expect(reconcileTemporaryMaterialModeReceipts([], waiting.receipts).groups).toEqual([])
})