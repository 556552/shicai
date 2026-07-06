import { createTagsRepository } from './tags.repository.mjs'

export function createTagsService(ctx) {
  const repository = createTagsRepository(ctx)

  return {
    async load_tag_center(payload, req) {
      return repository.load_tag_center(payload, req)
    },

    async load_tag_suggestions(payload, req) {
      return repository.load_tag_suggestions(payload, req)
    },

    async rename_tag(payload, req) {
      return repository.rename_tag(payload, req)
    },

    async merge_tags(payload, req) {
      return repository.merge_tags(payload, req)
    },

    async delete_tag(payload, req) {
      return repository.delete_tag(payload, req)
    },

    async update_tag_meta(payload, req) {
      return repository.update_tag_meta(payload, req)
    },

    async cleanup_unused_tags(payload, req) {
      return repository.cleanup_unused_tags(payload, req)
    },

    async list_auto_tag_rules(payload, req) {
      return repository.list_auto_tag_rules(payload, req)
    },

    async save_auto_tag_rule(payload, req) {
      return repository.save_auto_tag_rule(payload, req)
    },

    async delete_auto_tag_rule(payload, req) {
      return repository.delete_auto_tag_rule(payload, req)
    },

    async apply_auto_tag_rules(payload, req) {
      return repository.apply_auto_tag_rules(payload, req)
    },
  }
}
