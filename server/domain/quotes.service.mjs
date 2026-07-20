import { createQuotesRepository } from './quotes.repository.mjs'

export function createQuotesService(ctx) {
  const repository = createQuotesRepository(ctx)

  return {
    async export_quote_group(payload, req) {
      return repository.export_quote_group(payload, req)
    },

    async load_quote_page(payload, req) {
      return repository.load_quote_page(payload, req)
    },

    async pick_quote_spotlight(payload, req) {
      return repository.pick_quote_spotlight(payload, req)
    },

    async save_quote_spotlight_preference(payload, req) {
      return repository.save_quote_spotlight_preference(payload, req)
    },

    async create_quote_group(payload, req) {
      return repository.create_quote_group(payload, req)
    },

    async rename_quote_group(payload, req) {
      return repository.rename_quote_group(payload, req)
    },

    async delete_quote_group(payload, req) {
      return repository.delete_quote_group(payload, req)
    },

    async add_quotes(payload, req) {
      return repository.add_quotes(payload, req)
    },

    async update_quote(payload, req) {
      return repository.update_quote(payload, req)
    },

    async record_quote_click(payload, req) {
      return repository.record_quote_click(payload, req)
    },

    async delete_quote(payload, req) {
      return repository.delete_quote(payload, req)
    },
  }
}
