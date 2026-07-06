import { createAccessRepository } from './access.repository.mjs'

export function createAccessService(ctx) {
  const repository = createAccessRepository(ctx)

  return {
    async access_status(payload, req) {
      return repository.access_status(payload, req)
    },

    async verify_access(payload, req) {
      return repository.verify_access(payload, req)
    },

    async load_app_data(payload, req) {
      return repository.load_app_data(payload, req)
    },

    async global_search(payload, req) {
      return repository.global_search(payload, req)
    },

    async initialize_database(payload, req) {
      return repository.initialize_database(payload, req)
    },

    async test_connection(payload, req) {
      return repository.test_connection(payload, req)
    },

    async save_app_settings(payload, req) {
      return repository.save_app_settings(payload, req)
    },
  }
}
