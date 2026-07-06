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

    async load_access_audit(payload, req) {
      return service.load_access_audit(payload, req)
    },

    async revoke_access_sessions(payload, req) {
      return service.revoke_access_sessions(payload, req)
    },

    async save_access_mode(payload, req) {
      return service.save_access_mode(payload, req)
    },

    async issue_api_token(payload, req) {
      return service.issue_api_token(payload, req)
    },

    async load_open_capabilities(payload, req) {
      return service.load_open_capabilities(payload, req)
    },

    async save_open_capabilities(payload, req) {
      return service.save_open_capabilities(payload, req)
    },

    async test_open_webhook(payload, req) {
      return service.test_open_webhook(payload, req)
    },

    async bookmark_save(payload, req) {
      return service.bookmark_save(payload, req)
    },

    async load_app_data(payload, req) {
      return service.load_app_data(payload, req)
    },

    async global_search(payload, req) {
      return service.global_search(payload, req)
    },

    async load_config_templates(payload, req) {
      return service.load_config_templates(payload, req)
    },

    async save_config_template(payload, req) {
      return service.save_config_template(payload, req)
    },

    async copy_config_template(payload, req) {
      return service.copy_config_template(payload, req)
    },

    async delete_config_template(payload, req) {
      return service.delete_config_template(payload, req)
    },

    async apply_config_template(payload, req) {
      return service.apply_config_template(payload, req)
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
