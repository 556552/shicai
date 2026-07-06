import { createMemoryService } from './memory.service.mjs'

export function createMemoryCommands(ctx) {
  const service = createMemoryService(ctx)

  return {
    async backfill_memory_plans(payload, req) {
      return service.backfill_memory_plans(payload, req)
    },

    async update_memory_review_status(payload, req) {
      return service.update_memory_review_status(payload, req)
    },

    async rate_memory_review(payload, req) {
      return service.rate_memory_review(payload, req)
    },

    async undo_last_memory_review(payload, req) {
      return service.undo_last_memory_review(payload, req)
    },

    async update_memory_plan_note(payload, req) {
      return service.update_memory_plan_note(payload, req)
    },

    async batch_handle_memory_leeches(payload, req) {
      return service.batch_handle_memory_leeches(payload, req)
    },

    async adjust_memory_weights(payload, req) {
      return service.adjust_memory_weights(payload, req)
    },

    async export_memory_reviews(payload, req) {
      return service.export_memory_reviews(payload, req)
    },

    async load_memory_timeline(payload, req) {
      return service.load_memory_timeline(payload, req)
    },
  }
}
