import {
  BROWSER_BACKUP_RESTORE_MAX_BYTES,
  BROWSER_JSON_BACKUP_RESTORE_MAX_BYTES,
  loadLibraryFileCapabilities,
  downloadBackupZipFromBrowser,
  pickBrowserFiles,
  restoreBackupZipFromBrowser,
} from '../backend'
import {
  dateStamp,
  formatFileSize,
  type AppData,
  type BackupData,
  type ConfirmAction,
  type MutationResult,
} from './appSupport'
import type { useFileBackend, useOpsBackend } from './backendHooks'
import type { useBackgroundLibrary } from './useBackgroundLibrary'
import { validateBrowserBackupRestoreFiles } from './appStateHelpers'

type BackupBackground = Pick<ReturnType<typeof useBackgroundLibrary>, 'refreshAfterRestore' | 'summary'>
type BackupFileBackend = Pick<ReturnType<typeof useFileBackend>, 'exportTextFile'>
type BackupOpsBackend = Pick<ReturnType<typeof useOpsBackend>, 'createBackup' | 'restoreBackup'>

type UseBackupActionsOptions = {
  applyData: (data: AppData | null | undefined) => unknown
  background: BackupBackground
  browserMode: boolean
  data: AppData | null
  fileBackend: BackupFileBackend
  opsBackend: BackupOpsBackend
  requestConfirm: (action: ConfirmAction) => Promise<boolean>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  setNotice: (message: string) => void
}

/** 导出与恢复完整备份；桌面 JSON 超出恢复预算时复用 ZIP。 */
export function useBackupActions({
  applyData,
  background,
  browserMode,
  data,
  fileBackend,
  opsBackend,
  requestConfirm,
  runAction,
  setNotice,
}: UseBackupActionsOptions) {
  async function exportZipBackup() {
    const exported = await downloadBackupZipFromBrowser()
    const warningSummary = exported.warningCount ? `；警告 ${exported.warningCount} 条` : ''
    setNotice(`已发起完整备份下载：${exported.fileName}；图片数据 ${formatFileSize(exported.assetBytes)}${warningSummary}`)
  }

  async function exportBackup() {
    await runAction(async () => {
      if (browserMode) {
        await exportZipBackup()
        return
      }
      let backup: BackupData
      try {
        backup = await opsBackend.createBackup()
      } catch (error) {
        const code = error instanceof Error && 'code' in error ? error.code : ''
        // 仅容量拒绝可切换格式；鉴权、数据库或文件错误保持原样，避免掩盖失败。
        if (code !== 'BACKUP_JSON_BODY_BUDGET_EXCEEDED' && code !== 'BACKUP_JSON_ASSET_BUDGET_EXCEEDED') throw error
        await exportZipBackup()
        return
      }
      const content = JSON.stringify(backup)
      const fileName = `random-token-backup-${dateStamp()}.json`
      const backupSummary = `图片数据 ${formatFileSize(backup.assetBytes ?? 0)}`
      const warningSummary = backup.warnings?.length
        ? `；警告 ${backup.warnings.length} 条：${backup.warnings.slice(0, 2).join('、')}`
        : ''
      const exportedPath = await fileBackend.exportTextFile(fileName, content)
      if (exportedPath) setNotice(`已导出备份：${exportedPath}；${backupSummary}${warningSummary}`)
    })
  }

  async function restoreParsedBackup(backup: BackupData) {
    await runAction(async () => {
      const result = await opsBackend.restoreBackup(backup)
      applyData(result.data)
      await background.refreshAfterRestore()
      setNotice(result.message)
    })
  }

  async function restoreBrowserBackup(imported: File) {
    await runAction(async () => {
      // 两端直接上传磁盘 File；即使服务端预算为 GiB，也不会先在 JS 构造整块 ArrayBuffer。
      const result = await restoreBackupZipFromBrowser<MutationResult>(imported)
      applyData(result.data)
      await background.refreshAfterRestore()
      setNotice(result.message)
    })
  }

  async function requestBackupRestoreConfirmation(backup: BackupData | undefined, fileName: string, onConfirm: () => Promise<void>) {
    const preview = await import('./backupPreview')
    const context = { data, backgroundSummary: background.summary }
    // 中文注释：JSON 使用真实记录数；ZIP 保持流式上传，未读取的数量明确标为待校验。
    void requestConfirm({
      dialogClassName: 'restore-impact-dialog',
      eyebrow: '恢复影响预览',
      title: '恢复影响预览',
      notice: '即将恢复所选备份，先核对影响范围。',
      metrics: preview.restorePreviewMetrics(backup ?? null, context),
      description: backup === undefined
        ? `${fileName} 是完整 ZIP 备份，将覆盖当前素材库、素材、历史、语录、记忆、媒体文件和设置。`
        : preview.restorePreviewDescription(backup, fileName, context),
      confirmText: '确认恢复所选备份',
      danger: true,
      onConfirm,
    })
  }

  async function restoreBackupFromFile() {
    await runAction(async () => {
      // WebView 与浏览器共用文件选择，ZIP 和 JSON 均按服务端预算验证。
      const capabilities = await loadLibraryFileCapabilities()
      const maxZipBytes = capabilities.maxZipRestoreBytes ?? BROWSER_BACKUP_RESTORE_MAX_BYTES
      const maxJsonBytes = capabilities.maxJsonRestoreBytes ?? BROWSER_JSON_BACKUP_RESTORE_MAX_BYTES
      const [imported] = await pickBrowserFiles(
        '.zip,.json,application/zip,application/json,text/plain',
        {
          maxBytes: Math.max(maxZipBytes, maxJsonBytes),
          label: '备份文件',
          validateFiles: (files) => {
            if (files.length > 1) throw new Error('一次只能恢复一个备份文件')
            validateBrowserBackupRestoreFiles(files, maxJsonBytes)
            if (files.some((file) => /\.zip$/i.test(file.name) && file.size > maxZipBytes)) throw new Error(`ZIP 备份超过服务端恢复上限 ${formatFileSize(maxZipBytes)}`)
          },
        },
      )
      if (!imported) return
      if (imported.name.toLowerCase().endsWith('.zip') || imported.type.includes('zip')) {
        await requestBackupRestoreConfirmation(undefined, imported.name, () => restoreBrowserBackup(imported))
        return
      }
      let backup: BackupData
      try {
        backup = JSON.parse(await imported.text()) as BackupData
      } catch {
        setNotice('备份文件格式不正确')
        return
      }
      await requestBackupRestoreConfirmation(backup, imported.name, () => restoreParsedBackup(backup))
    })
  }

  return { exportBackup, importBackup: restoreBackupFromFile }
}
