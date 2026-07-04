import { createHistoryService } from './history.service.mjs'

export function createHistoryCommands(ctx) {
  const service = createHistoryService(ctx)

  return {
    async load_history(payload, req) {
      return service.load_history(payload, req)
    },

    async load_history_page(payload, req) {
      return service.load_history_page(payload, req)
    },

    async save_generation_history(payload, req) {
      return service.save_generation_history(payload, req)
    },

    async save_preset(payload, req) {
      return service.save_preset(payload, req)
    },

    async delete_preset(payload, req) {
      return service.delete_preset(payload, req)
    },

    async load_history_result(payload, req) {
      return service.load_history_result(payload, req)
    },

    async load_history_detail(payload, req) {
      return service.load_history_detail(payload, req)
    },

    async toggle_history_favorite(payload, req) {
      return service.toggle_history_favorite(payload, req)
    },

    async delete_history(payload, req) {
      return service.delete_history(payload, req)
    },

    async clear_history(payload, req) {
      return service.clear_history(payload, req)
    },
  }
}
