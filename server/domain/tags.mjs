import { createTagsService } from './tags.service.mjs'

export function createTagsCommands(ctx) {
  const service = createTagsService(ctx)

  return {
    async load_tag_center(payload, req) {
      return service.load_tag_center(payload, req)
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
  }
}
