import { createImportsService } from './imports.service.mjs'

export function createImportsCommands(ctx) {
  const service = createImportsService(ctx)

  return {
    async check_import_capacity(payload, req) {
      return service.check_import_capacity(payload, req)
    },

    async list_import_sessions(payload, req) {
      return service.list_import_sessions(payload, req)
    },

    async create_import_session(payload, req) {
      return service.create_import_session(payload, req)
    },

    async stage_import_item_asset(payload, req) {
      return service.stage_import_item_asset(payload, req)
    },

    async get_import_item_asset(payload, req) {
      return service.get_import_item_asset(payload, req)
    },
    async load_import_session_detail(payload, req) {
      return service.load_import_session_detail(payload, req)
    },

    async cleanup_import_session_staging(payload, req) {
      return service.cleanup_import_session_staging(payload, req)
    },

    async cleanup_import_sessions(payload, req) {
      return service.cleanup_import_sessions(payload, req)
    },

    async enqueue_import_session(payload, req) {
      return service.enqueue_import_session(payload, req)
    },

    async update_import_session_priority(payload, req) {
      return service.update_import_session_priority(payload, req)
    },

    async pause_import_session(payload, req) {
      return service.pause_import_session(payload, req)
    },

    async cancel_import_session(payload, req) {
      return service.cancel_import_session(payload, req)
    },

    async retry_failed_import_items(payload, req) {
      return service.retry_failed_import_items(payload, req)
    },

    async retry_import_item(payload, req) {
      return service.retry_import_item(payload, req)
    },

    async commit_import_session(payload, req) {
      return service.commit_import_session(payload, req)
    },

    async upsert_import_items(payload, req) {
      return service.upsert_import_items(payload, req)
    },

    async update_import_session(payload, req) {
      return service.update_import_session(payload, req)
    },

    async update_import_items(payload, req) {
      return service.update_import_items(payload, req)
    },

    async rollback_import_session(payload, req) {
      return service.rollback_import_session(payload, req)
    },
  }
}
