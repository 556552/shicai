import {
  emptyPayload,
  optionalString,
  plainObject,
  requiredString,
} from './commandSchemaUtils.mjs'

function validateManagedBackup(payload) {
  const source = plainObject(payload)
  return {
    backupId: requiredString(source.backupId, '备份恢复点', 240),
  }
}

function validateRestoreManagedBackup(payload) {
  const source = validateManagedBackup(payload)
  return {
    ...source,
    expectedChecksum: optionalString(plainObject(payload).expectedChecksum, '备份预览校验值', 64),
  }
}

export const BACKUP_COMMAND_PAYLOAD_SCHEMAS = {
  list_managed_backups: emptyPayload,
  preview_managed_backup: validateManagedBackup,
  restore_managed_backup: validateRestoreManagedBackup,
  verify_managed_backup: validateManagedBackup,
}
