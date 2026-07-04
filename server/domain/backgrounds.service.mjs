import { createBackgroundsRepository } from './backgrounds.repository.mjs'

export function createBackgroundsService(ctx) {
  const repository = createBackgroundsRepository(ctx)

  return {
    async list_background_assets(payload, req) {
      return repository.list_background_assets(payload, req)
    },

    async pick_background_asset(payload, req) {
      return repository.pick_background_asset(payload, req)
    },

    async upload_background_asset(payload, req) {
      return repository.upload_background_asset(payload, req)
    },

    async update_background_asset(payload, req) {
      return repository.update_background_asset(payload, req)
    },

    async delete_background_asset(payload, req) {
      return repository.delete_background_asset(payload, req)
    },
  }
}
