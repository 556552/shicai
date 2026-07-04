import { createQuotesService } from './quotes.service.mjs'

export function createQuotesCommands(ctx) {
  const service = createQuotesService(ctx)

  return {
    async create_quote_group(payload, req) {
      return service.create_quote_group(payload, req)
    },

    async rename_quote_group(payload, req) {
      return service.rename_quote_group(payload, req)
    },

    async delete_quote_group(payload, req) {
      return service.delete_quote_group(payload, req)
    },

    async add_quotes(payload, req) {
      return service.add_quotes(payload, req)
    },

    async update_quote(payload, req) {
      return service.update_quote(payload, req)
    },

    async record_quote_click(payload, req) {
      return service.record_quote_click(payload, req)
    },

    async delete_quote(payload, req) {
      return service.delete_quote(payload, req)
    },
  }
}
