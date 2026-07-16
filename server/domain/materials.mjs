import { createMaterialsService } from './materials.service.mjs'

export function createMaterialsCommands(ctx) {
  const service = createMaterialsService(ctx)

  return {
    async load_recycle_bin(payload, req) {
      return service.load_recycle_bin(payload, req)
    },

    async restore_recycle_entry(payload, req) {
      return service.restore_recycle_entry(payload, req)
    },

    async load_operation_journal(payload, req) {
      return service.load_operation_journal(payload, req)
    },

    async load_data_diagnostics(payload, req) {
      return service.load_data_diagnostics(payload, req)
    },

    async export_diagnostic_bundle(payload, req) {
      return service.export_diagnostic_bundle(payload, req)
    },

    async undo_operation(payload, req) {
      return service.undo_operation(payload, req)
    },

    async load_material_versions(payload, req) {
      return service.load_material_versions(payload, req)
    },

    async restore_material_version(payload, req) {
      return service.restore_material_version(payload, req)
    },

    async run_media_consistency_check(payload, req) {
      return service.run_media_consistency_check(payload, req)
    },

    async create_group(payload, req) {
      return service.create_group(payload, req)
    },

    async create_material_category(payload, req) {
      return service.create_material_category(payload, req)
    },

    async rename_material_category(payload, req) {
      return service.rename_material_category(payload, req)
    },

    async delete_material_category(payload, req) {
      return service.delete_material_category(payload, req)
    },

    async assign_groups_to_category(payload, req) {
      return service.assign_groups_to_category(payload, req)
    },

    async copy_group(payload, req) {
      return service.copy_group(payload, req)
    },

    async archive_group(payload, req) {
      return service.archive_group(payload, req)
    },

    async merge_groups(payload, req) {
      return service.merge_groups(payload, req)
    },

    async rename_group(payload, req) {
      return service.rename_group(payload, req)
    },

    async save_group_display_config(payload, req) {
      return service.save_group_display_config(payload, req)
    },

    async record_display_observation(payload, req) {
      return service.record_display_observation(payload, req)
    },

    async delete_group(payload, req) {
      return service.delete_group(payload, req)
    },

    async add_items(payload, req) {
      return service.add_items(payload, req)
    },

    async add_complex_items(payload, req) {
      return service.add_complex_items(payload, req)
    },

    async get_material_detail(payload, req) {
      return service.get_material_detail(payload, req)
    },

    async update_complex_item(payload, req) {
      return service.update_complex_item(payload, req)
    },

    async load_items_for_groups(payload, req) {
      return service.load_items_for_groups(payload, req)
    },

    async load_material_page(payload, req) {
      return service.load_material_page(payload, req)
    },

    async update_item(payload, req) {
      return service.update_item(payload, req)
    },

    async delete_item(payload, req) {
      return service.delete_item(payload, req)
    },

    async batch_update_items(payload, req) {
      return service.batch_update_items(payload, req)
    },

    async batch_replace_items(payload, req) {
      return service.batch_replace_items(payload, req)
    },

    async batch_update_item_weights(payload, req) {
      return service.batch_update_item_weights(payload, req)
    },

    async batch_delete_items(payload, req) {
      return service.batch_delete_items(payload, req)
    },

    async move_items(payload, req) {
      return service.move_items(payload, req)
    },

    async move_items_to_new_group(payload, req) {
      return service.move_items_to_new_group(payload, req)
    },

    async update_item_meta(payload, req) {
      return service.update_item_meta(payload, req)
    },

    async clear_group_items(payload, req) {
      return service.clear_group_items(payload, req)
    },
  }
}
