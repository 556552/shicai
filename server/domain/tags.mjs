import { createTagsService } from './tags.service.mjs'

export function createTagsCommands(ctx) {
  const service = createTagsService(ctx)

  return {
    async load_tag_center(payload, req) {
      return service.load_tag_center(payload, req)
    },

    async load_tag_suggestions(payload, req) {
      return service.load_tag_suggestions(payload, req)
    },

    async rename_tag(payload, req) {
      return service.rename_tag(payload, req)
    },

    async merge_tags(payload, req) {
      return service.merge_tags(payload, req)
    },

    async delete_tag(payload, req) {
      return service.delete_tag(payload, req)
    },

    async update_tag_meta(payload, req) {
      return service.update_tag_meta(payload, req)
    },

    async cleanup_unused_tags(payload, req) {
      return service.cleanup_unused_tags(payload, req)
    },

    async list_auto_tag_rules(payload, req) {
      return service.list_auto_tag_rules(payload, req)
    },

    async save_auto_tag_rule(payload, req) {
      return service.save_auto_tag_rule(payload, req)
    },

    async delete_auto_tag_rule(payload, req) {
      return service.delete_auto_tag_rule(payload, req)
    },

    async apply_auto_tag_rules(payload, req) {
      return service.apply_auto_tag_rules(payload, req)
    },
  }
}
