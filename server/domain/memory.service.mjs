import { createMemoryRepository } from './memory.repository.mjs'

export function createMemoryService(ctx) {
  const repository = createMemoryRepository(ctx)

  return {
    async backfill_memory_plans(payload, req) {
      return repository.backfill_memory_plans(payload, req)
    },

    async update_memory_review_status(payload, req) {
      return repository.update_memory_review_status(payload, req)
    },

    async rate_memory_review(payload, req) {
      return repository.rate_memory_review(payload, req)
    },

    async undo_last_memory_review(payload, req) {
      return repository.undo_last_memory_review(payload, req)
    },

    async update_memory_plan_note(payload, req) {
      return repository.update_memory_plan_note(payload, req)
    },

    async batch_handle_memory_leeches(payload, req) {
      return repository.batch_handle_memory_leeches(payload, req)
    },

    async adjust_memory_weights(payload, req) {
      return repository.adjust_memory_weights(payload, req)
    },

    async export_memory_reviews(payload, req) {
      return repository.export_memory_reviews(payload, req)
    },

    async load_memory_timeline(payload, req) {
      return repository.load_memory_timeline(payload, req)
    },
  }
}
