import { createBackupService } from './backup.service.mjs'

export function createBackupCommands(ctx) {
  const service = createBackupService(ctx)

  return {
    async create_backup(payload, req) {
      return service.create_backup(payload, req)
    },

    async restore_backup(payload, req) {
      return service.restore_backup(payload, req)
    },
  }
}
