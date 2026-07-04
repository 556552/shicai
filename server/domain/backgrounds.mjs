import { createBackgroundsService } from './backgrounds.service.mjs'

export function createBackgroundsCommands(ctx) {
  const service = createBackgroundsService(ctx)

  return {
    async list_background_assets(payload, req) {
      return service.list_background_assets(payload, req)
    },

    async pick_background_asset(payload, req) {
      return service.pick_background_asset(payload, req)
    },

    async upload_background_asset(payload, req) {
      return service.upload_background_asset(payload, req)
    },

    async update_background_asset(payload, req) {
      return service.update_background_asset(payload, req)
    },

    async delete_background_asset(payload, req) {
      return service.delete_background_asset(payload, req)
    },
  }
}
