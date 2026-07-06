import { createAccessService } from './access.service.mjs'

export function createAccessCommands(ctx) {
  const service = createAccessService(ctx)

  return {
    async access_status(payload, req) {
      return service.access_status(payload, req)
    },

    async verify_access(payload, req) {
      return service.verify_access(payload, req)
    },

    async load_app_data(payload, req) {
      return service.load_app_data(payload, req)
    },

    async global_search(payload, req) {
      return service.global_search(payload, req)
    },

    async initialize_database(payload, req) {
      return service.initialize_database(payload, req)
    },

    async test_connection(payload, req) {
      return service.test_connection(payload, req)
    },

    async save_app_settings(payload, req) {
      return service.save_app_settings(payload, req)
    },
  }
}
