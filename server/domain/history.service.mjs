import { createHistoryRepository } from './history.repository.mjs'

export function createHistoryService(ctx) {
  const repository = createHistoryRepository(ctx)

  return {
    async load_history(payload, req) {
      return repository.load_history(payload, req)
    },

    async load_history_page(payload, req) {
      return repository.load_history_page(payload, req)
    },

    async save_generation_history(payload, req) {
      return repository.save_generation_history(payload, req)
    },

    async save_preset(payload, req) {
      return repository.save_preset(payload, req)
    },

    async delete_preset(payload, req) {
      return repository.delete_preset(payload, req)
    },

    async load_history_result(payload, req) {
      return repository.load_history_result(payload, req)
    },

    async load_history_detail(payload, req) {
      return repository.load_history_detail(payload, req)
    },

    async toggle_history_favorite(payload, req) {
      return repository.toggle_history_favorite(payload, req)
    },

    async delete_history(payload, req) {
      return repository.delete_history(payload, req)
    },

    async clear_history(payload, req) {
      return repository.clear_history(payload, req)
    },
  }
}
