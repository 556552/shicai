import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackgroundAsset } from './backgrounds'
import { createBackgroundLibraryActions } from './backgroundLibraryActions'
import { createLatestRequestGate } from './useBackgroundLibrary'

const { optimize, palette } = vi.hoisted(() => ({ optimize: vi.fn(), palette: vi.fn() }))
vi.mock('./appSupport', async (original) => ({
  ...await original<typeof import('./appSupport')>(), optimizedImageUpload: optimize,
}))
vi.mock('./visualIdentity', async (original) => ({
  ...await original<typeof import('./visualIdentity')>(), resolveAmbientImagePalette: palette,
}))

function asset(id: number): BackgroundAsset {
  return { id, title: `背景 ${id}`, fileName: `${id}.png`, mimeType: 'image/png', fileSize: 100,
    contentHash: `image-${id}`, palette: null, tags: [], weight: 1, enabled: true, motionPreset: 'soft',
    effectBeat: null, effectScene: '', url: `/media/${id}`, thumbnailUrl: `/media/${id}/thumbnail`,
    createdAt: null, updatedAt: null }
}

function fixture() {
  const selected = asset(1)
  const state = { active: true, assets: [selected], fullscreen: selected as BackgroundAsset | null,
    detail: selected as BackgroundAsset | null }
  const context: Parameters<typeof createBackgroundLibraryActions>[0] = {
    backend: { uploadBackgroundAsset: vi.fn(() => Promise.resolve(asset(2))),
      updateBackgroundAsset: vi.fn(() => Promise.resolve({ ...selected, enabled: false })),
      deleteBackgroundAsset: vi.fn(() => Promise.resolve({ deletedCount: 1, message: '已移入回收站' })) },
    isCurrent: () => state.active,
    cancelPendingPick: vi.fn(),
    maxUploadFiles: 2,
    mergeAsset: vi.fn(),
    onNotice: vi.fn(),
    refresh: vi.fn(() => Promise.resolve()),
    pickedSeedRef: { current: 'result:before-delete' },
    selectionRef: { current: { id: selected.id, contentHash: selected.contentHash } },
    saveSelection: vi.fn(),
    setAssets: (update) => { state.assets = typeof update === 'function' ? update(state.assets) : update },
    setDetailAsset: (update) => { state.detail = typeof update === 'function' ? update(state.detail) : update },
    setFullscreenBackground: (update) => { state.fullscreen = typeof update === 'function' ? update(state.fullscreen) : update },
  }
  return { state, context, actions: createBackgroundLibraryActions(context) }
}

beforeEach(() => {
  optimize.mockReset().mockResolvedValue({ dataBase64: 'image-data', thumbnailDataBase64: 'thumbnail-data' })
  palette.mockReset().mockResolvedValue(null)
})

describe('on-demand background library writes', () => {
  it('preserves bounded image validation, import order and current fixed selection', async () => {
    const { actions, state, context } = fixture()
    const files = [new File(['a'], 'a.png', { type: 'image/png' }),
      new File(['bad'], 'bad.txt', { type: 'text/plain' }), new File(['b'], 'b.webp', { type: 'image/webp' })]
    await actions.uploadFiles(files)
    expect(optimize.mock.calls.map(([file]) => (file as File).name)).toEqual(['a.png', 'b.webp'])
    expect(palette).toHaveBeenCalledWith('thumbnail-data')
    expect(context.backend.uploadBackgroundAsset).toHaveBeenNthCalledWith(1, {
      title: 'a', image: { dataBase64: 'image-data', thumbnailDataBase64: 'thumbnail-data' }, palette: null, motionPreset: 'soft',
    })
    expect(context.mergeAsset).toHaveBeenCalledTimes(2)
    expect(state.fullscreen?.id).toBe(1)
    expect(context.saveSelection).not.toHaveBeenCalled()
    expect(context.refresh).toHaveBeenCalledOnce()
    expect(context.onNotice).toHaveBeenLastCalledWith('已导入背景图 2 张')
  })

  it('does not apply an upload response or continue a batch after the account changes', async () => {
    const { actions, state, context } = fixture()
    vi.mocked(context.backend.uploadBackgroundAsset).mockImplementationOnce(() => {
      state.active = false
      return Promise.resolve(asset(2))
    })
    await actions.uploadFiles([new File(['a'], 'a.png', { type: 'image/png' }), new File(['b'], 'b.png', { type: 'image/png' })])
    expect(context.backend.uploadBackgroundAsset).toHaveBeenCalledOnce()
    expect(context.mergeAsset).not.toHaveBeenCalled()
    expect(context.refresh).not.toHaveBeenCalled()
    expect(context.onNotice).not.toHaveBeenCalled()
  })

  it('keeps a background selected while the first upload is still processing', async () => {
    const { actions, state } = fixture()
    state.fullscreen = null
    optimize.mockImplementationOnce(() => {
      state.fullscreen = asset(9)
      return Promise.resolve({ dataBase64: 'image-data' })
    })
    await actions.uploadFiles([new File(['a'], 'a.png', { type: 'image/png' })])
    expect(state.fullscreen).toEqual(asset(9))
  })

  it('updates random eligibility without cancelling fixed selection', async () => {
    const { actions, context } = fixture()
    await actions.updateAsset(asset(1), { enabled: false })
    expect(context.backend.updateBackgroundAsset).toHaveBeenCalledWith(1, { enabled: false })
    expect(context.mergeAsset).toHaveBeenCalledWith({ ...asset(1), enabled: false })
    expect(context.saveSelection).not.toHaveBeenCalled()
    expect(context.refresh).toHaveBeenCalledOnce()
  })

  it('clears a deleted current image and its fixed preference while preserving other images', async () => {
    const { actions, state, context } = fixture()
    state.assets.push(asset(2))
    expect(await actions.deleteAsset(asset(1))).toBe(true)
    expect(context.saveSelection).toHaveBeenCalledWith(null)
    expect(state.assets.map((value) => value.id)).toEqual([2])
    expect(state.fullscreen).toBeNull()
    expect(state.detail).toBeNull()
    expect(context.pickedSeedRef.current).toBe('')
    expect(context.refresh).toHaveBeenCalledOnce()
  })

  it('invalidates an in-flight fixed-image refresh before deleting its selected image', async () => {
    const { actions, state, context } = fixture()
    const gate = createLatestRequestGate()
    const requestId = gate.begin()
    context.cancelPendingPick = () => gate.invalidate()
    let completeRefresh!: (value: BackgroundAsset) => void
    const pendingRefresh = new Promise<BackgroundAsset>((resolve) => { completeRefresh = resolve }).then((image) => {
      if (gate.isCurrent(requestId)) state.fullscreen = image
    })

    expect(await actions.deleteAsset(asset(1))).toBe(true)
    completeRefresh(asset(1))
    await pendingRefresh

    expect(gate.isCurrent(requestId)).toBe(false)
    expect(state.fullscreen).toBeNull()
    expect(context.saveSelection).toHaveBeenCalledWith(null)
  })

  it('ignores update and delete responses after a session change', async () => {
    const { actions, state, context } = fixture()
    vi.mocked(context.backend.updateBackgroundAsset).mockImplementationOnce(() => { state.active = false; return Promise.resolve(asset(1)) })
    await actions.updateAsset(asset(1), { title: 'renamed' })
    expect(context.mergeAsset).not.toHaveBeenCalled()
    expect(await actions.deleteAsset(asset(1))).toBe(false)
    expect(context.backend.deleteBackgroundAsset).not.toHaveBeenCalled()
    expect(context.saveSelection).not.toHaveBeenCalled()
    expect(state.fullscreen?.id).toBe(1)
    expect(context.refresh).not.toHaveBeenCalled()
  })
})