import { describe, expect, it } from 'vitest'
// @ts-expect-error Server runtime modules do not expose TypeScript declarations.
import { completeImportSessionIfIdle, failRunningImportSession } from '../server/runtime/import-queue.mjs'
import appSource from './App.tsx?raw'
import browserImportsRepository from '../server/domain/imports.repository.mjs?raw'
import tauriImportCommands from '../src-tauri/src/import_commands.rs?raw'

describe('import queue state machine', () => {
  it('completes a claimed session only when no unfinished item remains', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = []
    const conn = {
      async execute(sql: string, params: unknown[]) {
        calls.push({ sql, params })
        return [{ affectedRows: 1 }]
      },
    }

    await expect(completeImportSessionIfIdle(conn, 12)).resolves.toBe(true)
    expect(calls[0]?.sql).toContain("status = 'completed'")
    expect(calls[0]?.sql).toContain("status = 'running'")
    expect(calls[0]?.sql).toContain('NOT EXISTS')
    expect(calls[0]?.params).toEqual([12, 12])
  })

  it('records queue-level failures without overwriting terminal sessions', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = []
    const conn = {
      async execute(sql: string, params: unknown[]) {
        calls.push({ sql, params })
        return [{ affectedRows: 1 }]
      },
    }

    await failRunningImportSession(conn, 15, new Error('数据库连接中断'))
    expect(calls[0]?.sql).toContain("status = 'failed'")
    expect(calls[0]?.sql).toContain("status = 'running'")
    expect(calls[0]?.params).toEqual(['数据库连接中断', 15])
  })

  it('keeps queued counts separate and guards both backend implementations', () => {
    expect(appSource).toContain('queuedCount = drafts.length')
    expect(appSource).not.toContain('savedCount = drafts.length')
    expect(appSource).not.toContain('safeUpdateImportSession(activeImportSession')
    expect(appSource).not.toContain("safeUpdateImportSession(importTask.session, {\n          status: 'running'")
    expect(browserImportsRepository).toContain("status IN ('pending', 'preparing', 'paused', 'failed', 'cancelled')")
    expect(browserImportsRepository).toContain("status NOT IN ('completed', 'failed', 'cancelled', 'rolled_back')")
    expect(tauriImportCommands).toContain("status = 'failed'")
    expect(tauriImportCommands).toContain('无法完成空导入任务')
    expect(tauriImportCommands).toContain("status NOT IN ('completed', 'failed', 'cancelled', 'rolled_back')")
  })

  it('marks completed imports as synchronized only after a successful refresh', () => {
    const refreshIndex = appSource.indexOf('const refreshed = await loadDataForGroup(selectedGroupId)')
    const synchronizedIndex = appSource.indexOf('pendingSyncKeys.forEach((syncKey) => syncedCompletedImportRef.current.add(syncKey))')

    expect(refreshIndex).toBeGreaterThan(-1)
    expect(synchronizedIndex).toBeGreaterThan(refreshIndex)
    expect(appSource).toContain('window.setTimeout(() => void syncCompletedImports(), IMPORT_SESSION_POLL_MS)')
  })
})
