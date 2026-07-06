import { createTagsRepository } from './tags.repository.mjs'

export function createTagsService(ctx) {
  const repository = createTagsRepository(ctx)

  return {
    async load_tag_center(payload, req) {
      return repository.load_tag_center(payload, req)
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
  }
}
