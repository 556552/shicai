import { createBackupRepository } from './backup.repository.mjs'

export function createBackupService(ctx) {
  const repository = createBackupRepository(ctx)

  return {
    async create_backup(payload, req) {
      return repository.create_backup(payload, req)
    },

    async restore_backup(payload, req) {
      return repository.restore_backup(payload, req)
    },
  }
}
