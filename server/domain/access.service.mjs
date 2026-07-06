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

    async load_access_audit(payload, req) {
      return repository.load_access_audit(payload, req)
    },

    async revoke_access_sessions(payload, req) {
      return repository.revoke_access_sessions(payload, req)
    },

    async save_access_mode(payload, req) {
      return repository.save_access_mode(payload, req)
    },

    async issue_api_token(payload, req) {
      return repository.issue_api_token(payload, req)
    },

    async load_open_capabilities(payload, req) {
      return repository.load_open_capabilities(payload, req)
    },

    async save_open_capabilities(payload, req) {
      return repository.save_open_capabilities(payload, req)
    },

    async test_open_webhook(payload, req) {
      return repository.test_open_webhook(payload, req)
    },

    async bookmark_save(payload, req) {
      return repository.bookmark_save(payload, req)
    },

    async load_app_data(payload, req) {
      return repository.load_app_data(payload, req)
    },

    async global_search(payload, req) {
      return repository.global_search(payload, req)
    },

    async load_config_templates(payload, req) {
      return repository.load_config_templates(payload, req)
    },

    async save_config_template(payload, req) {
      return repository.save_config_template(payload, req)
    },

    async copy_config_template(payload, req) {
      return repository.copy_config_template(payload, req)
    },

    async delete_config_template(payload, req) {
      return repository.delete_config_template(payload, req)
    },

    async apply_config_template(payload, req) {
      return repository.apply_config_template(payload, req)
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
