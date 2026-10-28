import { describe, expect, it } from 'vitest'
import systemFacadeSource from './modules/useAppSystemFacade.ts?raw'
import backupActionsSource from './modules/useBackupActions.ts?raw'

describe('backup actions contract', () => {
  it('keeps backup import and export orchestration outside the application shell', () => {
    expect(systemFacadeSource).toContain('useBackupActions({')
    expect(systemFacadeSource).not.toContain('async function restoreBackupFromFile')
    expect(systemFacadeSource).not.toContain('async function exportBackup')
  })

  it('uses server restore budgets and uploads the original ZIP File without eager ArrayBuffer decoding', () => {
    expect(backupActionsSource).toContain('loadLibraryFileCapabilities()')
    expect(backupActionsSource).toContain('maxZipRestoreBytes')
    expect(backupActionsSource).toContain('maxJsonRestoreBytes')
    expect(backupActionsSource).not.toContain('pickBinaryFileFromBrowser')
    expect(backupActionsSource).not.toContain('new TextDecoder().decode(imported.content)')
  })

  it('keeps ZIP restore, data refresh, and media refresh in order', () => {
    const restoreIndex = backupActionsSource.indexOf('await restoreBackupZipFromBrowser<MutationResult>')
    const applyIndex = backupActionsSource.indexOf('applyData(result.data)', restoreIndex)
    const refreshIndex = backupActionsSource.indexOf('await background.refreshAfterRestore()', applyIndex)
    const noticeIndex = backupActionsSource.indexOf('setNotice(result.message)', refreshIndex)

    expect(restoreIndex).toBeGreaterThan(-1)
    expect(applyIndex).toBeGreaterThan(restoreIndex)
    expect(refreshIndex).toBeGreaterThan(applyIndex)
    expect(noticeIndex).toBeGreaterThan(refreshIndex)
  })

  it('keeps ZIP and JSON paths on one explicit destructive confirmation', () => {
    expect(backupActionsSource).toContain("title: '恢复影响预览'")
    expect(backupActionsSource).toContain("confirmText: '确认恢复所选备份'")
    expect(backupActionsSource).toContain('danger: true')
    // 三种文件入口复用同一确认逻辑，危险标记无需重复三份。
    expect(backupActionsSource.match(/await requestBackupRestoreConfirmation\(/g)?.length).toBe(3)
  })
})
