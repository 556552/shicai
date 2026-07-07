import { createImportsRepository } from './imports.repository.mjs'

export function createImportsService(ctx) {
  const repository = createImportsRepository(ctx)

  return {
    async check_import_capacity(payload, req) {
      return repository.check_import_capacity(payload, req)
    },

    async list_import_sessions(payload, req) {
      return repository.list_import_sessions(payload, req)
    },

    async create_import_session(payload, req) {
      return repository.create_import_session(payload, req)
    },

    async stage_import_item_asset(payload, req) {
      return repository.stage_import_item_asset(payload, req)
    },

    async get_import_item_asset(payload, req) {
      return repository.get_import_item_asset(payload, req)
    },
    async load_import_session_detail(payload, req) {
      return repository.load_import_session_detail(payload, req)
    },

    async cleanup_import_session_staging(payload, req) {
      return repository.cleanup_import_session_staging(payload, req)
    },

    async cleanup_import_sessions(payload, req) {
      return repository.cleanup_import_sessions(payload, req)
    },

    async enqueue_import_session(payload, req) {
      return repository.enqueue_import_session(payload, req)
    },

    async update_import_session_priority(payload, req) {
      return repository.update_import_session_priority(payload, req)
    },

    async pause_import_session(payload, req) {
      return repository.pause_import_session(payload, req)
    },

    async cancel_import_session(payload, req) {
      return repository.cancel_import_session(payload, req)
    },

    async retry_failed_import_items(payload, req) {
      return repository.retry_failed_import_items(payload, req)
    },

    async retry_import_item(payload, req) {
      return repository.retry_import_item(payload, req)
    },

    async commit_import_session(payload, req) {
      return repository.commit_import_session(payload, req)
    },

    async upsert_import_items(payload, req) {
      return repository.upsert_import_items(payload, req)
    },

    async update_import_session(payload, req) {
      return repository.update_import_session(payload, req)
    },

    async update_import_items(payload, req) {
      return repository.update_import_items(payload, req)
    },

    async rollback_import_session(payload, req) {
      return repository.rollback_import_session(payload, req)
    },
  }
}
