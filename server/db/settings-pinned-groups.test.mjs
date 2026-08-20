import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { DEFAULT_SETTINGS, normalizePinnedMaterialGroupIds } from './settings.mjs'

const settingsSource = readFileSync(new URL('./settings.mjs', import.meta.url), 'utf8')

test('素材库置顶名单归一化保序去重并截断到 8 个', () => {
  assert.deepEqual(DEFAULT_SETTINGS.pinnedMaterialGroupIds, [])
  assert.deepEqual(normalizePinnedMaterialGroupIds(null), [])
  assert.deepEqual(normalizePinnedMaterialGroupIds(['3', 3, -1, 0, 5.8, 9]), [3, 5, 9])
  assert.deepEqual(normalizePinnedMaterialGroupIds('[9,5,3]'), [9, 5, 3])
  assert.deepEqual(
    normalizePinnedMaterialGroupIds(Array.from({ length: 12 }, (_, index) => index + 1)),
    [1, 2, 3, 4, 5, 6, 7, 8],
  )
})

test('应用设置读写包含素材库置顶键', () => {
  assert.match(settingsSource, /material_pinned_group_ids/)
  assert.match(settingsSource, /normalizePinnedMaterialGroupIds\(/)
  assert.match(settingsSource, /values\.get\('material_pinned_group_ids'\)/)
})
