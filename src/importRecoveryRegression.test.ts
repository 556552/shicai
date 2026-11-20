import { describe, expect, it } from 'vitest'
import { buildImportPreviewRows, importAcceptedCount, type ImportPreviewState } from './importPreview'
import { IMPORT_PREVIEW_FIXTURES } from './importFixtures'
import { createImportsRepository } from '../server/domain/imports.repository.mjs'
import browserImportsRepository from '../server/domain/imports.repository.mjs?raw'
import materialHelpersSource from '../server/runtime/material-helpers.mjs?raw'
import importPreparedAssetsSource from '../server/runtime/import-prepared-assets.mjs?raw'
import { strictDependencyContext } from '../server/runtime/dependency-context.mjs'

function materialRetryPayload(preview: ImportPreviewState) {
  return preview.rows
    .filter((row) =>
      preview.strategy === 'keep' ||
      row.status === 'new' ||
      ((preview.strategy === 'merge' || preview.strategy === 'replace') && row.status === 'existing'),
    )
    .map((row) => row.value)
}

describe('failed import recovery regression', () => {
  it('keeps preview rows reusable after a failed save and produces stable retry payloads', () => {
    const fixture = IMPORT_PREVIEW_FIXTURES.find((item) => item.name === 'recovery retry preserves normalized identity')
    if (!fixture) throw new Error('missing recovery fixture')
    const rows = buildImportPreviewRows(fixture.values, fixture.existing)
    const failedPreview: ImportPreviewState = {
      target: 'materials',
      fileName: 'recovery.txt',
      rows,
      strategy: 'skip',
    }

    expect(importAcceptedCount(failedPreview)).toBe(1)
    expect(materialRetryPayload(failedPreview)).toEqual(['新恢复项'])

    const retryPreview: ImportPreviewState = {
      ...failedPreview,
      strategy: 'merge',
    }
    expect(importAcceptedCount(retryPreview)).toBe(3)
    expect(materialRetryPayload(retryPreview)).toEqual(['恢复项 #失败', '恢复项 #失败', '新恢复项'])
  })

  it('marks saved content as seen and reverses deduplication when a batched artifact save is retried', () => {
    const duplicateCheckIndex = browserImportsRepository.indexOf('payload.autoDeduplicate !== false && seen.has(contentHash)')
    const assetSaveIndex = browserImportsRepository.indexOf('INSERT INTO material_assets', duplicateCheckIndex)
    const savedItemIndex = browserImportsRepository.indexOf('savedItemUpdates.push({ id: item.id, itemId, targetGroupId })')
    const seenAddIndex = browserImportsRepository.indexOf('seen.add(contentHash)')
    expect(duplicateCheckIndex).toBeGreaterThan(-1)
    expect(assetSaveIndex).toBeGreaterThan(duplicateCheckIndex)
    expect(savedItemIndex).toBeGreaterThan(assetSaveIndex)
    expect(seenAddIndex).toBeGreaterThan(savedItemIndex)
    // 状态现按批次更新；工件失败重试必须撤销本轮去重，不能把失败内容当作重复项。
    const rollbackIndex = browserImportsRepository.indexOf('ROLLBACK TO SAVEPOINT import_artifact_batch')
    const clearSeenIndex = browserImportsRepository.indexOf('for (const [id, hash] of addedHashes) seenByGroup.get(id)?.delete(hash)')
    expect(rollbackIndex).toBeGreaterThan(seenAddIndex)
    expect(clearSeenIndex).toBeGreaterThan(rollbackIndex)
    expect(browserImportsRepository.indexOf("UPDATE import_items SET status = 'saved'")).toBeGreaterThan(clearSeenIndex)
  })

  it('uses the shared idempotency helper directly for commit request ids', () => {
    expect(browserImportsRepository).toContain("import { normalizeClientRequestId } from '../runtime/idempotency.mjs'")
    expect(browserImportsRepository).not.toContain('    normalizeClientRequestId,')
  })

  it('fails during command registration when a repository dependency is missing', () => {
    const context = strictDependencyContext({ withConfiguredConn: () => undefined }, '测试仓库')
    expect(() => context.normalizeClientRequestId).toThrow('测试仓库依赖未注册：normalizeClientRequestId')
  })

  it('streams imported material images instead of retaining every image buffer', () => {
    expect(browserImportsRepository).not.toContain('images.push(await stagedAssetToMaterialImage(asset))')
    // 预写阶段逐张读取并保存，跨条目只保留已保存路径，不保留整批原图 Buffer。
    expect(browserImportsRepository).toContain('await prepareBatch(sessionId, jobId, staged, resolveImportStagingPath)')
    expect(importPreparedAssetsSource).toContain('for (const [index, entry] of entries.entries())')
    expect(importPreparedAssetsSource).toContain('await readSnapshot(resolvePath(entry.stagingFilePath), MAX_IMAGE_BYTES, entry.fileName)')
    expect(importPreparedAssetsSource).toContain('const saved = await saveMaterialAsset(0, image, index, { relativeDirectory })')
    expect(importPreparedAssetsSource).toContain('assets.push({ key: importPreparedAssetKey(entry), asset: saved,')
    expect(importPreparedAssetsSource).not.toContain('assets.push(image)')
    expect(materialHelpersSource).toContain('for await (const image of images)')
    expect(materialHelpersSource).toContain('assets.slice(start, start + 100)')
  })

  it('commits an empty leased import session without requiring a context request id normalizer', async () => {
    const connection = {
      query(sql: string) {
        if (sql.includes('FROM import_items')) return Promise.resolve([[]])
        return Promise.resolve([[]])
      },
    }
    const repository = createImportsRepository({
      actorLabel: () => 'test',
      appData: () => Promise.resolve({ ok: true }),
      loadImportSession: () => Promise.resolve({
        id: 12,
        sessionKey: 'import-session-12',
        status: 'running',
        lockedBy: 'test-worker',
        targetGroupId: 7,
        savedCount: 0,
        skippedCount: 0,
        failedCount: 0,
      }),
      withConfiguredConn: async (handler: (conn: typeof connection) => Promise<unknown>) => handler(connection),
    })

    await expect(repository.commit_import_session({ sessionId: 12, _queueWorkerId: 'test-worker' })).resolves.toMatchObject({
      message: '没有需要继续保存的导入项',
      savedCount: 0,
      skippedCount: 0,
      failedCount: 0,
    })
  })

  it('rejects direct commits that do not own the background queue lease', async () => {
    const repository = createImportsRepository({
      actorLabel: () => 'test',
      loadImportSession: () => Promise.resolve({
        id: 13,
        sessionKey: 'import-session-13',
        status: 'running',
        lockedBy: 'real-worker',
      }),
      withConfiguredConn: async (handler: (conn: object) => Promise<unknown>) => handler({}),
    })

    await expect(repository.commit_import_session({ sessionId: 13 })).rejects.toThrow(/后台队列/)
  })

  it('does not let stale preparation updates overwrite a queued task', async () => {
    let updateCalled = false
    const current = { id: 14, status: 'queued', preparedCount: 3, uploadedCount: 3 }
    const repository = createImportsRepository({
      loadImportSession: () => Promise.resolve(current),
      normalizeImportStatus: (value: unknown, fallback: string) =>
        typeof value === 'string' ? value : fallback,
      withConfiguredConn: async (handler: (conn: object) => Promise<unknown>) => handler({
        execute() {
          updateCalled = true
          return Promise.resolve([{ affectedRows: 1 }])
        },
      }),
    })

    await expect(repository.update_import_session({
      sessionId: 14,
      status: 'preparing',
      uploadedCount: 1,
    })).resolves.toEqual(current)
    expect(updateCalled).toBe(false)
  })

  it.each(['running', 'cancelled'])('retains %s task staging files for recovery', async (status) => {
    let removed = false
    const repository = createImportsRepository({
      loadImportSession: () => Promise.resolve({ id: 15, status }),
      removeImportSessionStaging: () => {
        removed = true
        return Promise.resolve()
      },
      withConfiguredConn: async (handler: (conn: object) => Promise<unknown>) => handler({}),
    })

    await expect(repository.cleanup_import_session_staging({ sessionId: 15 })).rejects.toThrow(/暂存文件需要保留/)
    expect(removed).toBe(false)
  })

  it('loads all import item previews in one bounded window query', async () => {
    const captured: Array<{ sql: string; params: unknown[] }> = []
    const connection = {
      query(sql: string, params: unknown[] = []) {
        captured.push({ sql, params })
        if (sql.includes('group_archived') || (sql.includes('g.archived') && sql.includes('LEFT JOIN material_groups'))) {
          return Promise.resolve([[]])
        }
        if (sql.includes('FROM import_sessions')) {
          return Promise.resolve([[{ id: 7, total_count: 0 }, { id: 8, total_count: 0 }]])
        }
        return Promise.resolve([[]])
      },
    }
    const repository = createImportsRepository({
      boundedPositiveInteger: (value: unknown, fallback: number) => Number(value) || fallback,
      importSessionFromRow: (row: { id: number; total_count: number }) => ({
        id: row.id,
        totalCount: row.total_count,
      }),
      importItemFromRow: (row: unknown) => row,
      withConfiguredConn: async (handler: (conn: typeof connection) => Promise<unknown>) => handler(connection),
    })

    await repository.list_import_sessions({ limit: 30, searchTerm: '' })

    expect(captured).toHaveLength(3)
    expect(captured[0]?.sql).toMatch(/LEFT JOIN material_groups/)
    const previewQuery = captured[2]
    if (!previewQuery) throw new Error('missing import session preview query')
    expect(previewQuery.sql).toMatch(/ROW_NUMBER\(\) OVER/)
    expect(previewQuery.sql).toMatch(/preview_rank <= \d+/)
    expect(previewQuery.params).toEqual([7, 8])
  })

  it('reconciles unavailable import targets before listing sessions', async () => {
    const captured: string[] = []
    const repository = createImportsRepository({
      boundedPositiveInteger: (value: unknown, fallback: number) => Number(value) || fallback,
      importSessionFromRow: () => ({ id: 1, totalCount: 0 }),
      importItemFromRow: (row: unknown) => row,
      withConfiguredConn: async (handler: (conn: { query: (sql: string) => Promise<unknown[][]> }) => Promise<unknown>) => handler({
        query: (sql: string) => {
          captured.push(sql)
          return Promise.resolve([[]])
        },
      }),
    })
    await repository.list_import_sessions({ limit: 30, searchTerm: '', includeItems: false })
    expect(captured[0]).toMatch(/LEFT JOIN material_groups/)
    // 不可用范围包含归档父库、模块容器与已删除库，保持和写入口的同一判定。
    expect(captured[0]).toMatch(/OR NOT \(g\.deleted_at IS NULL AND g\.archived = 0 AND /)
    expect(captured[0]).toContain('parent.archived = 0')
    expect(captured[0]).toContain("content_mode IN ('direct', 'mixed')")
  })

  it('refuses to enqueue image imports whose staging file disappeared', async () => {
    const connection = {
      beginTransaction: () => Promise.resolve(),
      commit: () => Promise.resolve(),
      rollback: () => Promise.resolve(),
      execute(sql: string) {
        // 就绪检查先在读租约查状态和文件，再由入队事务加锁复核。
        if (sql.includes('FROM import_sessions')) return Promise.resolve([[{ status: 'preparing', deleted_at: null }]])
        if (sql.includes('SELECT ii.id')) {
          return Promise.resolve([[{ client_item_id: 'image-1', item_type: 'image', asset_count: 1 }]])
        }
        if (sql.includes('FROM import_item_assets')) {
          return Promise.resolve([[{
            client_item_id: 'image-1',
            file_name: 'page-1.webp',
            file_size: 1024,
            staging_file_path: 'uploads/import-staging/session/image-1.webp',
            thumbnail_size: 0,
            thumbnail_staging_file_path: null,
          }]])
        }
        return Promise.resolve([{ affectedRows: 1 }])
      },
    }
    const repository = createImportsRepository({
      importItemFromRow: (row: { client_item_id: string; item_type: string }) => ({
        clientItemId: row.client_item_id,
        itemType: row.item_type,
        sourceMeta: { imageCount: 1 },
      }),
      loadImportSession: () => Promise.resolve({ id: 19, status: 'preparing', totalCount: 1 }),
      numberOrZero: (value: unknown) => Number(value) || 0,
      resolveImportStagingPath: (value: string) => value,
      stat: () => Promise.reject(Object.assign(new Error('missing'), { code: 'ENOENT' })),
      withConfiguredConn: async (handler: (conn: typeof connection) => Promise<unknown>) => handler(connection),
    })

    await expect(repository.enqueue_import_session({ sessionId: 19 })).rejects.toThrow('导入暂存文件缺失：page-1.webp')
  })

  it('stages browser assets atomically and only cleans files created by the failed retry', () => {
    expect(browserImportsRepository).toContain('.stage-pending-${randomUUID()}')
    expect(browserImportsRepository).toContain('writeImportStagingFile(file.pending, file.image.buffer)')
    expect(browserImportsRepository).toContain('await publishLink(file.pending, file.target); linked.push(file.target)')
    expect(browserImportsRepository).toContain("error?.code !== 'EEXIST'")
    expect(browserImportsRepository).toContain('if (transaction && !commitAttempted)')
    expect(browserImportsRepository).toContain('linked.map((file) => unlink(file))')
    expect(browserImportsRepository).toContain('files.map((file) => unlink(file.pending))')
    expect(browserImportsRepository).not.toContain('const writtenPaths = [relativePath, thumbnailRelativePath].filter(Boolean)')
  })
})
