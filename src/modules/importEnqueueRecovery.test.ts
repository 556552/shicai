import { describe, expect, it, vi } from 'vitest'
import { useImportTaskCreation } from './useImportTaskCreation'

vi.mock('react', async (original) => ({ ...await original<typeof import('react')>(), useRef: (current: unknown) => ({ current }) }))
vi.mock('./appSupport', async (original) => ({
  ...await original<typeof import('./appSupport')>(),
  importStorageWarning: () => Promise.resolve(''),
  enrichImportItemsWithWorker: (_drafts: unknown, items: unknown) => Promise.resolve(items),
}))
const stage = vi.hoisted(() => vi.fn(() => Promise.resolve(1)))
vi.mock('./importAssetStaging', () => ({ stageImportBatchAssets: stage }))

function ImportTaskFixture() {
  type Options = Parameters<typeof useImportTaskCreation>[0]
  const createImportSession = vi.fn(() => Promise.resolve({ id: 1, status: 'preparing' }))
  const enqueueImportSession = vi.fn().mockRejectedValueOnce(new Error('回执丢失')).mockResolvedValue({ id: 1, status: 'queued' })
  const options = {
    backend: { createImportSession, enqueueImportSession, checkImportCapacity: vi.fn(), upsertImportItems: vi.fn(), updateImportSession: vi.fn(() => Promise.resolve({ id: 1, status: 'preparing' })) },
    cancelRequestedRef: { current: false }, currentSessionRef: { current: null }, refreshSessions: () => Promise.resolve(),
    runAction: async (action: () => Promise<void>) => { try { await action(); return true } catch { return false } },
    setNotice: vi.fn(), setSessions: vi.fn(), setUploadProgress: vi.fn(),
  } as unknown as Options
  return { ...useImportTaskCreation(options), createImportSession, enqueueImportSession }
}

describe('带图素材入队回执恢复', () => {
  it('等待素材暂存完成后才进入后台队列', async () => {
    let finishStage!: (count: number) => void
    stage.mockClear()
    stage.mockImplementationOnce(() => new Promise<number>((resolve) => { finishStage = resolve }))
    const actions = ImportTaskFixture()
    actions.enqueueImportSession.mockReset().mockResolvedValue({ id: 1, status: 'queued' })
    const drafts = [{ id: 'draft', title: '暂存顺序', text: '正文', images: [new File(['image'], 'image.png', { type: 'image/png' })] }]
    const saved = actions.saveComplexDraftEntries(drafts, 1)
    await vi.waitFor(() => expect(stage).toHaveBeenCalledTimes(1))
    expect(actions.enqueueImportSession).not.toHaveBeenCalled()
    finishStage(1)
    await expect(saved).resolves.toMatchObject({ ok: true, queuedCount: 1 })
    expect(actions.enqueueImportSession).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('素材暂存失败时保留草稿且不把不完整任务入队', async () => {
    stage.mockRejectedValueOnce(new Error('图片上传失败'))
    const actions = ImportTaskFixture()
    const drafts = [{ id: 'draft', title: '暂存失败', text: '正文', images: [new File(['image'], 'image.png', { type: 'image/png' })] }]
    await expect(actions.saveComplexDraftEntries(drafts, 1)).resolves.toMatchObject({ ok: false, savedCount: 0, failedMessage: '导入暂存失败：图片上传失败' })
    expect(actions.enqueueImportSession).not.toHaveBeenCalled()
    expect(drafts).toHaveLength(1)
  })

  it('入队回执丢失后重试同一草稿，只确认原任务而不重复创建或上传', async () => {
    stage.mockClear()
    const actions = ImportTaskFixture()
    const drafts = [{ id: 'draft', title: 'AI图文', text: '完整正文', images: [new File(['image'], 'image.png', { type: 'image/png' })] }]
    expect((await actions.saveComplexDraftEntries(drafts, 1)).ok).toBe(false)
    expect(await actions.saveComplexDraftEntries([...drafts], 1)).toMatchObject({ ok: true, queuedCount: 1 })
    expect(actions.createImportSession).toHaveBeenCalledTimes(1)
    expect(stage).toHaveBeenCalledTimes(1)
    expect(actions.enqueueImportSession.mock.calls).toEqual([[1], [1]])
    expect((await actions.saveComplexDraftEntries(drafts, 1)).ok).toBe(true)
    expect(actions.createImportSession).toHaveBeenCalledTimes(2)
  })
})