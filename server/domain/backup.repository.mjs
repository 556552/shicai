import { loadAutomationState } from '../runtime/automation-scheduler.mjs'
import {
  listManagedBackups,
  previewManagedBackup,
  restoreManagedBackup,
  verifyManagedBackup,
} from '../runtime/managed-backups.mjs'
import { SEARCH_CONFIG } from '../search/config.mjs'
import { resetSearchIndexConnection } from '../search/indexer.mjs'

export function createBackupRepository(ctx) {
  const {
    actorLabel,
    appData,
    createBackupData,
    restoreBackupData,
    restoreBackupZip,
    restoreBackupZipFile,
    withConfiguredConn,
    writeBackupStatus,
    writeRestoreOperationJournal,
  } = ctx

  const backupCommands = {
    async create_backup(payload) {
      return withConfiguredConn(async (conn) => {
        const backup = await createBackupData(conn)
        await writeBackupStatus({
          kind: 'json',
          successfulAt: new Date().toISOString(),
          assetBytes: backup.assetBytes ?? 0,
          warningCount: backup.warnings?.length ?? 0,
        })
        return payload?.label ? { ...backup, label: payload.label } : backup
      })
    },

    async restore_backup(payload, req) {
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const backup = payload?.backup
        if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
          throw new Error('备份文件格式不正确')
        }
        const defaultGroupId = await restoreBackupData(conn, backup, {
          afterRestore: () => writeRestoreOperationJournal(conn, { actorLabel: actor, backup, source: 'json' }),
        })
        await resetSearchIndexConnection(conn, SEARCH_CONFIG)
        return {
          message: '备份已恢复',
          data: await appData(defaultGroupId),
        }
      })
    },

    async list_managed_backups() {
      return listManagedBackups()
    },

    async verify_managed_backup(payload) {
      return verifyManagedBackup(payload.backupId)
    },

    async preview_managed_backup(payload) {
      return previewManagedBackup(payload.backupId, { withConfiguredConn })
    },

    async restore_managed_backup(payload, req) {
      const state = await loadAutomationState()
      return restoreManagedBackup(payload.backupId, payload.expectedChecksum, {
        actorLabel: actorLabel(req, payload),
        appData,
        previewRequired: state.tasks.backup.backupPreviewBeforeRestore !== false,
        restoreBackupZip,
        restoreBackupZipFile: async (conn, filePath, options) => {
          const result = await restoreBackupZipFile(conn, filePath, options)
          await resetSearchIndexConnection(conn, SEARCH_CONFIG)
          return result
        },
        withConfiguredConn,
        writeRestoreOperationJournal,
      })
    },
  }

  return {
    ...backupCommands,
  }
}
