import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_IMAGE_UPLOADS_PER_REQUEST } from '../../shared/commandSchemaUtils.mjs'
import { BackendResponseError } from '../backend'
import type { ComplexMaterialPayload, MutationResult } from './appSupport'
import type { TemporaryMaterial } from './simpleGeneration'
import { createTemporaryMaterialSaveAttempt, saveTemporaryMaterialAttempt } from './temporaryMaterialSave'

const fixture = vi.hoisted(() => ({ scope: 'temporary-save-workspace', imagePayloads: vi.fn() }))
vi.mock('./offlineQueueScope', () => ({ offlineQueueScope: () => fixture.scope }))
vi.mock('./appSupport', async (original) => ({ ...await original<typeof import('./appSupport')>(), materialImagePayloads: fixture.imagePayloads }))

const item = (id: number, value = `素材 ${id}`, images: File[] = []): TemporaryMaterial => ({ id, value, title: '', images })
function receipt(entries: ComplexMaterialPayload[], duplicate = false): MutationResult {
  const outcomes = entries.map((entry, index) => ({ clientId: entry.clientId!, status: duplicate ? 'duplicate' as const : 'saved' as const, itemId: index + 1 }))
  return { message: '保存完成', outcomes, insertedIds: duplicate ? [] : outcomes.map((entry) => entry.itemId), insertedValues: duplicate ? [] : entries.map((entry) => entry.text), data: {} as never }
}
const backend = () => ({ addComplexItems: vi.fn<(groupId: number, entries: ComplexMaterialPayload[], deduplicate?: boolean, requestId?: string) => Promise<MutationResult>>((_groupId, entries) => Promise.resolve(receipt(entries))) })

beforeEach(() => {
  fixture.scope = 'temporary-save-workspace'
  fixture.imagePayloads.mockReset().mockImplementation((files: File[]) => Promise.resolve(files.map((file) => ({ fileName: file.name, mimeType: file.type, dataBase64: 'data:image/png;base64,YQ==' }))))
})

describe('temporary material permanent save', () => {
  it('saves all 10000 entries in bounded batches, preserving repeated and multiline content', async () => {
    const materials = Array.from({ length: 10000 }, (_, index) => item(index, '重复内容\n第二行'))
    const attempt = createTemporaryMaterialSaveAttempt(materials, 4)
    const service = backend()
    const progress = vi.fn()
    await expect(saveTemporaryMaterialAttempt(attempt, service, { onProgress: progress })).resolves.toMatchObject({ savedCount: 10000, skippedCount: 0 })
    expect(service.addComplexItems).toHaveBeenCalledTimes(4)
    for (const call of service.addComplexItems.mock.calls) {
      expect(call[0]).toBe(4); expect(call[1]).toHaveLength(2500); expect(call[2]).toBe(false)
      expect(call[1][0].text).toBe('重复内容\n第二行')
    }
    expect(progress).toHaveBeenLastCalledWith(10000, 10000)
    await saveTemporaryMaterialAttempt(attempt, service)
    expect(service.addComplexItems).toHaveBeenCalledTimes(4)
  })

  it('resumes after a lost response with frozen image payload and the same request ID', async () => {
    const image = new File(['picture'], 'source.png', { type: 'image/png' })
    const materials = Array.from({ length: 2501 }, (_, index) => item(index, `内容 ${index}`))
    materials[2500] = item(2500, '图片内容', [image])
    const attempt = createTemporaryMaterialSaveAttempt(materials, 7)
    const service = backend()
    let loseResponse = true
    service.addComplexItems.mockImplementation((_groupId, entries) => {
      if (entries[0].images.length && loseResponse) { loseResponse = false; return Promise.reject(new Error('响应丢失')) }
      return Promise.resolve(receipt(entries))
    })
    await expect(saveTemporaryMaterialAttempt(attempt, service)).rejects.toThrow('响应丢失')
    const confirmed = attempt.processedCount
    expect(confirmed).toBeGreaterThan(0)
    expect(attempt.busy).toBe(false)
    const failedCall = service.addComplexItems.mock.calls.at(-1)!
    const conversions = fixture.imagePayloads.mock.calls.length
    await expect(saveTemporaryMaterialAttempt(attempt, service)).resolves.toMatchObject({ savedCount: 2501 })
    const retryCall = service.addComplexItems.mock.calls.at(-1)!
    expect(retryCall[1]).toBe(failedCall[1]); expect(retryCall[3]).toBe(failedCall[3])
    expect(fixture.imagePayloads).toHaveBeenCalledTimes(conversions)
    expect(attempt.processedCount).toBe(2501)
  })

  it('bounds cumulative images and refuses one oversized item before saving any batch', async () => {
    const image = new File(['a'], 'a.png', { type: 'image/png' })
    const service = backend()
    const materials = [item(1, '', Array.from({ length: 80 }, () => image)), item(2, '', Array.from({ length: 80 }, () => image))]
    await saveTemporaryMaterialAttempt(createTemporaryMaterialSaveAttempt(materials, 1), service)
    expect(service.addComplexItems).toHaveBeenCalledTimes(2)
    expect(() => createTemporaryMaterialSaveAttempt([item(1), item(2, '', Array.from({ length: MAX_IMAGE_UPLOADS_PER_REQUEST + 1 }, () => image))], 1)).toThrow('120 张图片')
  })

  it('splits actual encoded request bytes and refuses a single item beyond the configured budget', async () => {
    const service = backend()
    const attempt = createTemporaryMaterialSaveAttempt([item(1, '字'.repeat(600)), item(2, '字'.repeat(600))], 1, false, { maxRequestBytes: 4096 })
    await saveTemporaryMaterialAttempt(attempt, service)
    expect(service.addComplexItems).toHaveBeenCalledTimes(2)
    await expect(saveTemporaryMaterialAttempt(createTemporaryMaterialSaveAttempt([item(1, '字'.repeat(2000))], 1, false, { maxRequestBytes: 4096 }), service)).rejects.toThrow('单条素材超过')
    expect(service.addComplexItems).toHaveBeenCalledTimes(2)
  })

  it('counts explicit duplicates only when deduplication is enabled', async () => {
    const service = backend()
    service.addComplexItems.mockImplementation((_groupId, entries) => Promise.resolve(receipt(entries, true)))
    await expect(saveTemporaryMaterialAttempt(createTemporaryMaterialSaveAttempt([item(1), item(2)], 1, true), service)).resolves.toMatchObject({ savedCount: 0, skippedCount: 2 })
    const attempt = createTemporaryMaterialSaveAttempt([item(1)], 1)
    await expect(saveTemporaryMaterialAttempt(attempt, service)).rejects.toThrow('回执不完整')
    expect(attempt.processedCount).toBe(0)
  })

  it('does not acknowledge incomplete receipts and retries using the original payload', async () => {
    const service = backend()
    service.addComplexItems.mockImplementationOnce((_groupId, entries) => Promise.resolve({ ...receipt(entries), outcomes: [] }))
    const attempt = createTemporaryMaterialSaveAttempt([item(1)], 1)
    await expect(saveTemporaryMaterialAttempt(attempt, service)).rejects.toThrow('回执不完整')
    expect(attempt.completedBatches).toBe(0)
    expect(attempt.canReset).toBe(false)
    await expect(saveTemporaryMaterialAttempt(attempt, service)).resolves.toMatchObject({ savedCount: 1 })
    expect(service.addComplexItems.mock.calls[0][3]).toBe(service.addComplexItems.mock.calls[1][3])
  })

  it('keeps committed counts when refreshing fails and never repeats acknowledged writes', async () => {
    const service = backend()
    const attempt = createTemporaryMaterialSaveAttempt([item(1)], 1)
    await expect(saveTemporaryMaterialAttempt(attempt, service, { onSaved: () => Promise.reject(new Error('刷新失败')) })).resolves.toEqual({ savedCount: 1, skippedCount: 0, refreshFailed: true })
    await saveTemporaryMaterialAttempt(attempt, service)
    expect(service.addComplexItems).toHaveBeenCalledTimes(1)
  })

  it.each([400, 403, 404, 413, 422])('allows correcting the target after the first request is explicitly rejected (%s)', async (status) => {
    const service = backend()
    service.addComplexItems.mockRejectedValueOnce(new BackendResponseError('校验失败', { status }))
    const attempt = createTemporaryMaterialSaveAttempt([item(1)], 1)
    expect(attempt.canReset).toBe(true)
    await expect(saveTemporaryMaterialAttempt(attempt, service)).rejects.toThrow('校验失败')
    expect(attempt.hasRequested).toBe(true)
    expect(attempt.canReset).toBe(true)
    expect(attempt.processedCount).toBe(0)
  })

  it('keeps an uncertain request locked when a later retry returns 404', async () => {
    const service = backend()
    service.addComplexItems.mockRejectedValueOnce(new BackendResponseError('服务暂不可用', { status: 503 }))
      .mockRejectedValueOnce(new BackendResponseError('素材库已删除', { status: 404 }))
    const attempt = createTemporaryMaterialSaveAttempt([item(1)], 1)
    await expect(saveTemporaryMaterialAttempt(attempt, service)).rejects.toThrow('服务暂不可用')
    expect(attempt.canReset).toBe(false)
    await expect(saveTemporaryMaterialAttempt(attempt, service)).rejects.toThrow('素材库已删除')
    expect(attempt.canReset).toBe(false)
    expect(service.addComplexItems.mock.calls[0][3]).toBe(service.addComplexItems.mock.calls[1][3])
  })

  it('rejects concurrent requests and prevents saving into a changed workspace', async () => {
    const service = backend()
    let resolve!: (result: MutationResult) => void
    service.addComplexItems.mockImplementationOnce(() => new Promise((done) => { resolve = done }))
    const attempt = createTemporaryMaterialSaveAttempt([item(1)], 1)
    const saving = saveTemporaryMaterialAttempt(attempt, service)
    await expect(saveTemporaryMaterialAttempt(attempt, service)).rejects.toThrow('正在保存')
    await vi.waitFor(() => expect(resolve).toBeTypeOf('function'))
    fixture.scope = 'another-workspace'
    resolve(receipt(service.addComplexItems.mock.calls[0][1]))
    await expect(saving).rejects.toThrow('工作区已更换')
    expect(attempt.savedCount).toBe(1)
    await expect(saveTemporaryMaterialAttempt(attempt, service)).rejects.toThrow('工作区已更换')
    expect(service.addComplexItems).toHaveBeenCalledTimes(1)
  })
})