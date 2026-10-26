import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BACKGROUND_ASSET_SUMMARY, type BackgroundAsset, type BackgroundQueryPayload } from './backgrounds'
import { BackgroundsWorkspacePage, type BackgroundsWorkspacePageProps } from './backgroundsWorkspacePage'
import { BACKGROUND_ASSET_PAGE_SIZE } from './appStateHelpers'
import { validateBackgroundUploadFiles } from './backgroundLibraryActions'
import {
  createLatestRequestGate,
  createFullscreenBackgroundSeed,
  mergeBackgroundAssetList,
  mergeBackgroundAssetPage,
  patchBackgroundQuery,
  releaseFailedBackgroundSeed,
} from './useBackgroundLibrary'

function backgroundAsset(id: number, title = `背景 ${id}`): BackgroundAsset {
  return {
    id,
    title,
    fileName: `${id}.png`,
    mimeType: 'image/png',
    fileSize: 10,
    contentHash: `hash-${id}`,
    palette: null,
    tags: [],
    weight: 1,
    enabled: true,
    motionPreset: 'soft',
    effectBeat: null,
    effectScene: '',
    url: `/media/${id}.png`,
    thumbnailUrl: `/media/${id}-thumbnail.png`,
    createdAt: null,
    updatedAt: null,
  }
}

describe('background library state helpers', () => {
  it('distinguishes an unreadable library from an empty library and preserves previously loaded backgrounds', () => {
    const props: BackgroundsWorkspacePageProps = {
      assets: [], busy: false, current: null, enabledCount: 0, loading: false,
      loadError: '连接已断开', motionEnabled: true, selectionMode: 'random',
      onMotionChange() {}, onRandom() {}, onLoad() {}, onManage() {}, onSelectDetail() {},
      statusOk: true, summary: DEFAULT_BACKGROUND_ASSET_SUMMARY, totalCount: 0, weightTotal: 0,
    }
    const failed = renderToStaticMarkup(createElement(BackgroundsWorkspacePage, props))
    expect(failed).toContain('role="alert"')
    expect(failed).toContain('背景读取失败')
    expect(failed).toContain('连接已断开')
    expect(failed).toContain('重试')
    expect(failed).not.toContain('还没有背景图片')
    expect(failed).not.toContain('背景库摘要')

    const recovered = renderToStaticMarkup(createElement(BackgroundsWorkspacePage, { ...props, loadError: null }))
    expect(recovered).not.toContain('role="alert"')
    expect(recovered).toContain('还没有背景图片')

    const refreshed = renderToStaticMarkup(createElement(BackgroundsWorkspacePage, { ...props, assets: [backgroundAsset(1)] }))
    expect(refreshed).toContain('背景读取失败')
    expect(refreshed).toContain('最近背景图片')
    expect(refreshed).not.toContain('还没有背景图片')
  })

  it('prepends new assets and updates existing assets without changing their order', () => {
    const first = backgroundAsset(1)
    const second = backgroundAsset(2)

    expect(mergeBackgroundAssetList([first], second)).toEqual([second, first])
    expect(mergeBackgroundAssetList([first, second], backgroundAsset(2, '已更新'))).toEqual([
      first,
      backgroundAsset(2, '已更新'),
    ])
  })

  it('appends a page without duplicating assets already loaded', () => {
    const current = [backgroundAsset(1), backgroundAsset(2)]
    const nextPage = [backgroundAsset(2, '服务端新版本'), backgroundAsset(3)]

    expect(mergeBackgroundAssetPage(current, nextPage, true)).toEqual([
      backgroundAsset(1),
      backgroundAsset(2),
      backgroundAsset(3),
    ])
    expect(mergeBackgroundAssetPage(current, nextPage)).toBe(nextPage)
  })

  it('resets pagination whenever filters change', () => {
    const current: BackgroundQueryPayload = {
      searchTerm: '',
      statusFilter: 'all',
      motionFilter: 'all',
      sortMode: 'updated_desc',
      limit: 20,
      offset: 80,
    }

    expect(patchBackgroundQuery(current, { searchTerm: '山水', offset: 240 })).toMatchObject({
      searchTerm: '山水',
      limit: BACKGROUND_ASSET_PAGE_SIZE,
      offset: 0,
    })
  })

  it('keeps the fullscreen selection seed stable for the same result context', () => {
    expect(createFullscreenBackgroundSeed('result:abc:text', 12, 30))
      .toBe('fullscreen-background:result:abc:text:12:30')
    expect(createFullscreenBackgroundSeed('result:abc:text', undefined, 30))
      .toBe('fullscreen-background:result:abc:text::30')
  })

  it('only lets the latest request update results or clear loading state', () => {
    const gate = createLatestRequestGate()
    const firstRequest = gate.begin()
    const secondRequest = gate.begin()
    let loading = true

    expect(gate.isCurrent(firstRequest)).toBe(false)
    if (gate.isCurrent(firstRequest)) loading = false
    expect(loading).toBe(true)
    expect(gate.isCurrent(secondRequest)).toBe(true)
    if (gate.isCurrent(secondRequest)) loading = false
    expect(loading).toBe(false)

    gate.invalidate()
    expect(gate.isCurrent(secondRequest)).toBe(false)
  })

  it('releases a failed automatic-pick seed without unlocking newer requests', () => {
    expect(releaseFailedBackgroundSeed('result-a', 'result-a', 'failed')).toBe('')
    expect(releaseFailedBackgroundSeed('result-b', 'result-a', 'failed')).toBe('result-b')
    expect(releaseFailedBackgroundSeed('result-a', 'result-a', 'stale')).toBe('result-a')
    expect(releaseFailedBackgroundSeed('result-a', 'result-a', 'applied')).toBe('result-a')
  })

  it('bounds background batches and reuses material image validation', () => {
    const files = [
      { name: 'first.png', size: 100, type: 'image/png' },
      { name: 'too-large.png', size: 11 * 1024 * 1024, type: 'image/png' },
      { name: 'third.webp', size: 100, type: 'image/webp' },
    ] as File[]

    expect(validateBackgroundUploadFiles(files, 2)).toEqual({
      accepted: [files[0], files[2]],
      warning: '已跳过：too-large.png（超过 10MB）',
    })
  })

  it('counts valid overflow without letting rejected files consume the quota', () => {
    const files = [
      { name: 'bad.txt', size: 100, type: 'text/plain' },
      { name: 'first.png', size: 100, type: 'image/png' },
      { name: 'second.webp', size: 100, type: 'image/webp' },
      { name: 'third.jpg', size: 100, type: 'image/jpeg' },
    ] as File[]

    expect(validateBackgroundUploadFiles(files, 2)).toEqual({
      accepted: [files[1], files[2]],
      warning: '已跳过：bad.txt（格式不支持）；单次最多导入 2 张，已跳过其余 1 张有效图片',
    })
  })

  it('distinguishes bounded uninspected files from valid overflow', () => {
    const files = [
      ...Array.from({ length: 4 }, (_, index) => ({
        name: `bad-${index}.txt`,
        size: 100,
        type: 'text/plain',
      })),
      { name: 'not-inspected.png', size: 100, type: 'image/png' },
    ] as File[]

    const result = validateBackgroundUploadFiles(files, 1)

    expect(result.accepted).toEqual([])
    expect(result.warning).toContain('另有 1 张未检查')
    expect(result.warning).not.toContain('最多导入 1 张')
  })
})